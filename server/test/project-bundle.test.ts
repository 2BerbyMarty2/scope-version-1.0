import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { MAX_BUNDLE_BYTES, type BundleImportReply } from '@scope/shared/projectBundleSchema'
import { presetWorkflow } from '@scope/shared/workflowSchema'
import { createStep, OP_DEFINITIONS } from '@scope/shared/preprocessSteps'
import type { Runner } from '../src/process.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { backupName, backupRoutes } from '../src/routes/backup.ts'
import type { Routes } from '../src/routes/http.ts'
import { projectRoutes } from '../src/routes/projects.ts'

const base = await mkdtemp(path.join(tmpdir(), 'scope-bundle-'))
const closing: (() => void)[] = []
after(async () => {
  for (const close of closing) close()
  await rm(base, { recursive: true, force: true })
})

let count = 0
function database() {
  const file = path.join(base, `${++count}.sqlite`)
  const db = new ProjectRepository(file)
  closing.push(() => db.close())
  return { file, db }
}

const folder = { id: 'leaves', path: '/old-computer/leaves', access: 'both' as const }
const source = { fingerprint: 'a'.repeat(64), sourceRevision: '1:2:3:4:5', width: 600, height: 400 }
const classes = [{ id: 'leaf', name: 'Leaf', color: '#00805a' }]
const boxes = [{ id: 'box', classId: 'leaf', x: 0.1, y: 0.2, width: 0.3, height: 0.4 }]
const grayscale = createStep(OP_DEFINITIONS.find((entry) => entry.op === 'grayscale')!)

function filled(db: ProjectRepository) {
  const project = db.create({ name: 'Field', modelIds: ['yolo11n'], directories: [folder], purpose: 'Count', tags: ['leaf'] })
  const identity = { projectId: project.id, directoryId: folder.id, directoryPath: folder.path, name: 'leaf.png' }
  db.saveAnnotations(identity, source, { revision: 0, fingerprint: source.fingerprint, classes, boxes })
  db.saveAnnotations({ ...identity, name: 'empty.png' }, { ...source, fingerprint: 'b'.repeat(64) },
    { revision: 1, fingerprint: 'b'.repeat(64), classes, boxes: [] })
  db.rememberFolder(identity, folder.path)
  const recipe = db.createRecipe(project.id, { name: 'Gray', steps: [grayscale] })
  db.updateRecipe(project.id, recipe.id, { revision: 1, steps: [grayscale, grayscale] })
  db.saveGraph(project.id, {
    revision: 0,
    content: {
      activeFlowId: 'flow',
      flows: [{
        id: 'flow', name: 'Main', viewport: { x: 0, y: 0, zoom: 1 }, edges: [],
        nodes: [{ id: 'node', type: 'graphNode', position: { x: 1, y: 2 }, data: { kind: 'directory', refId: folder.id } }],
      }],
    },
  })
  db.recordRun(project.id, {
    id: 'run', exportId: 'export', modelId: 'yolo11n', epochs: 5, imageSize: 640, batch: 8, device: 'auto', seed: 0,
    createdAt: new Date().toISOString(), datasetName: 'field-v1', modelRevision: 'abc',
  })
  db.recordExport(project.id, {
    name: 'field-v1', path: '/old-computer/field-v1', counts: { train: { images: 2, boxes: [1] } }, classes: ['Leaf'],
    leftOut: 0, cutBoxes: 0, droppedBoxes: 0, split: { train: 100, val: 0, test: 0 }, seed: 0, recipe: null,
  })
  return { project, identity, recipe }
}

const saved = (db: ProjectRepository, id: string) => {
  const { exportedAt: _, runs: __, exports: ___, ...bundle } = db.exportBundle(id)
  return bundle
}

test('a project round-trips into a fresh database without grants, runs or exports', () => {
  const from = database()
  const { project } = filled(from.db)
  const bundle = JSON.parse(JSON.stringify(from.db.exportBundle(project.id)))
  assert.equal(bundle.runs.length, 1)
  assert.equal(bundle.exports[0].images, 2)

  const to = database()
  const preview = to.db.importBundle(bundle, 'preview')
  assert.deepEqual([preview.imported, preview.conflicts, preview.images, preview.boxes, preview.recipes, preview.flows, preview.runs, preview.exports],
    [null, [], 2, 1, 1, 1, 1, 1])
  assert.equal(to.db.list().some((entry) => entry.id === project.id), false)

  assert.deepEqual(to.db.importBundle(bundle, 'import').imported, { id: project.id, name: 'Field' })
  assert.deepEqual(saved(to.db, project.id), saved(from.db, project.id))
  assert.deepEqual(to.db.recipeRevisions(project.id, bundle.recipes[0].id).map((entry) => entry.revision), [2, 1])
  assert.deepEqual(to.db.rememberedFolders(project.id), [])
  assert.deepEqual(to.db.runs(project.id), [])
  assert.deepEqual(to.db.exports(project.id), [])
})

test('a duplicate is skipped, or copied under new ids', () => {
  const { db } = database()
  const { project, recipe } = filled(db)
  const bundle = JSON.parse(JSON.stringify(db.exportBundle(project.id)))
  const before = db.list().length

  const skipped = db.importBundle(bundle, 'import')
  assert.deepEqual([skipped.imported, skipped.conflicts], [null, ['id', 'name']])
  assert.equal(db.list().length, before)

  const first = db.importBundle(bundle, 'copy').imported!
  const second = db.importBundle(bundle, 'copy').imported!
  assert.deepEqual([first.name, second.name], ['Field (copy)', 'Field (copy 2)'])
  assert.notEqual(first.id, project.id)
  assert.notEqual(db.recipes(first.id)[0].id, recipe.id)
  assert.deepEqual(saved(db, first.id).images, saved(db, project.id).images)
  assert.deepEqual(db.rememberedFolders(first.id), [])
  assert.deepEqual(db.rememberedFolders(project.id), [folder.id])
})

test('imported labels return when the folder is assigned on the other computer', () => {
  const from = database()
  const { project, identity } = filled(from.db)
  const to = database()
  to.db.importBundle(JSON.parse(JSON.stringify(from.db.exportBundle(project.id))), 'import')

  // The same file elsewhere has another disk revision but the same content.
  const here = { ...source, sourceRevision: '9:9:9:9:9' }
  to.db.update(project.id, { directories: [{ id: 'local', path: '/new-computer/leaves', access: 'read' }] })
  const found = to.db.annotations({ ...identity, directoryId: 'local', directoryPath: '/new-computer/leaves' }, here)
  assert.deepEqual([found.reviewed, found.boxes, found.classes], [true, boxes, classes])
})

test('a file that is not a valid bundle writes nothing', () => {
  const from = database()
  const { project } = filled(from.db)
  const good = JSON.parse(JSON.stringify(from.db.exportBundle(project.id)))
  const to = database()
  const before = to.db.list()
  const bad = [
    null, 'text', {}, { ...good, schemaVersion: 2 }, { ...good, images: [{}] },
    { ...good, classes: { revision: 1, classes: [] } },
    { ...good, images: [good.images[0], good.images[0]] },
    { ...good, recipes: [{ ...good.recipes[0], revision: 7 }] },
    { ...good, recipes: [{ ...good.recipes[0], revisions: [{ revision: 2, savedAt: '', steps: [{ op: 'rm' }] }] }] },
  ]
  for (const input of bad) assert.throws(() => to.db.importBundle(input, 'import'), { status: 400 })
  assert.deepEqual(to.db.list(), before)
})

async function serve(routes: Routes) {
  const server = createServer((req, res) => routes.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closing.push(() => { server.close(); server.closeAllConnections(); void routes.close() })
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return { origin, post: (url: string, body: string, from = origin) =>
    fetch(origin + url, { method: 'POST', headers: { Origin: from, 'Content-Type': 'application/json' }, body }) }
}

test('the bundle routes export, preview and import, for the app only', async () => {
  const from = database()
  const { project } = filled(from.db)
  const source = await serve(projectRoutes(from.file))
  const exported = await fetch(`${source.origin}/api/projects/${project.id}/bundle`)
  assert.equal(exported.status, 200)
  const bundle: unknown = await exported.json()

  const to = database()
  const target = await serve(projectRoutes(to.file))
  const body = JSON.stringify({ action: 'import', bundle })
  assert.equal((await target.post('/api/projects/import-bundle', body, 'http://elsewhere.example')).status, 403)
  assert.equal((await target.post('/api/projects/import-bundle', '{')).status, 400)
  assert.equal((await target.post('/api/projects/import-bundle', 'x'.repeat(MAX_BUNDLE_BYTES + 2000))).status, 413)
  const reply = await target.post('/api/projects/import-bundle', body)
  assert.equal(reply.status, 200)
  assert.equal((await reply.json() as BundleImportReply).imported?.id, project.id)
})

test('a backup goes into the confirmed folder and never replaces a file', async () => {
  const { file, db } = database()
  const { project } = filled(db)
  const destination = await mkdtemp(path.join(base, 'backups-'))
  let picked: string | null = null
  const run: Runner = async () => ({ ok: true, stdout: JSON.stringify({ status: 'ok', value: picked }) })
  const now = new Date(2026, 0, 2, 3, 4, 5)
  assert.equal(backupName(now), 'scope-backup-20260102-030405.sqlite')
  const { post } = await serve(backupRoutes(base, file, run, () => now))
  const backUp = () => post('/api/system/backup-db', '{}')

  assert.equal((await post('/api/system/backup-db', '{}', 'http://elsewhere.example')).status, 403)
  assert.deepEqual(await (await backUp()).json(), { path: null })
  assert.deepEqual(readdirSync(destination), [])

  picked = destination
  const written = (await (await backUp()).json() as { path: string }).path
  assert.equal(written, path.join(destination, backupName(now)))
  const copy = new DatabaseSync(written, { readOnly: true })
  assert.equal(copy.prepare('PRAGMA integrity_check').get()?.integrity_check, 'ok')
  assert.ok(copy.prepare('SELECT 1 FROM projects WHERE id = ?').get(project.id))
  copy.close()

  writeFileSync(written, 'keep me')
  assert.equal((await backUp()).status, 409)
  assert.equal(readFileSync(written, 'utf8'), 'keep me')
})

test('ids that would reach another address are refused, and a deleted class never makes an unusable file', () => {
  const { db } = database()
  const { project } = filled(db)
  const good = JSON.parse(JSON.stringify(db.exportBundle(project.id)))
  const to = database()
  for (const bad of ['..', '.', '../../seed-tea-leaf-detection']) {
    assert.throws(() => to.db.importBundle({ ...good, project: { ...good.project, id: bad } }, 'import'), { status: 400 }, bad)
    assert.throws(() => to.db.importBundle({ ...good, recipes: [{ ...good.recipes[0], id: bad }] }, 'import'), { status: 400 }, bad)
  }

  // What is left behind when a class is deleted while a changed image still has a box of it.
  const { file, db: stale } = database()
  const left = filled(stale)
  const raw = new DatabaseSync(file)
  raw.prepare("UPDATE annotation_classes SET classes = '[]' WHERE project_id = ?").run(left.project.id)
  raw.close()
  const bundle = JSON.parse(JSON.stringify(stale.exportBundle(left.project.id)))
  assert.deepEqual(bundle.images.map((image: { boxes: unknown[] }) => image.boxes), [[], []])
  assert.equal(database().db.importBundle(bundle, 'import').imported!.id, left.project.id)
})

test('project bundles round-trip workflow and output defaults and accept legacy bundles', () => {
  const from = database()
  const wf = presetWorkflow('process-and-label')
  const defaults = {
    folderName: 'tea-leaves', layout: 'flat' as const, pattern: 'leaf_{index:04}',
    startIndex: 1, padding: 4, content: 'both' as const,
  }
  const project = from.db.create({ name: 'Configured', modelIds: [], directories: [], workflow: wf, outputDefaults: defaults })
  const bundle = JSON.parse(JSON.stringify(from.db.exportBundle(project.id)))

  const to = database()
  assert.deepEqual(to.db.importBundle(bundle, 'import').imported, { id: project.id, name: 'Configured' })
  const restored = to.db.list().find((entry) => entry.id === project.id)!
  assert.deepEqual(restored.workflow, wf)
  assert.deepEqual(restored.outputDefaults, defaults)

  // Legacy bundle without workflow or outputDefaults still imports cleanly.
  const { workflow: _w, outputDefaults: _o, ...legacyProject } = bundle.project
  const legacyBundle = { ...bundle, project: { ...legacyProject, id: 'legacy-bundle-id', name: 'Legacy' } }
  assert.deepEqual(to.db.importBundle(legacyBundle, 'import').imported, { id: 'legacy-bundle-id', name: 'Legacy' })
  assert.equal(to.db.list().find((entry) => entry.id === 'legacy-bundle-id')?.workflow, undefined)
})

import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { modelInfoSchema } from '../../client/src/types.ts'
import { modelFiles, type ModelFilesOptions } from '../src/ModelFiles.ts'
import type { Runner } from '../src/process.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'

const base = await mkdtemp(path.join(tmpdir(), 'scope-model-files-'))
const repositories: ProjectRepository[] = []
after(async () => {
  for (const db of repositories) db.close()
  await rm(base, { recursive: true, force: true })
})

let count = 0
function setup(options: ModelFilesOptions = {}) {
  const root = path.join(base, String(++count))
  const models = path.join(root, 'models')
  const trash = path.join(root, 'trash')
  for (const folder of ['model-info', 'models', 'trash', 'home']) mkdirSync(path.join(root, folder), { recursive: true })
  writeFileSync(path.join(root, 'model-info', 'yolo11n.json'), JSON.stringify({
    id: 'yolo11n', name: 'YOLO11n', type: 'detection', family: 'YOLO11',
    details: { architecture: 'YOLO11 (nano)', license: 'AGPL-3.0' },
  }))
  writeFileSync(path.join(root, 'model-info', 'sorter.json'), JSON.stringify({ id: 'sorter', name: 'Sorter', type: 'classification' }))
  const db = new ProjectRepository(path.join(root, 'db.sqlite'))
  repositories.push(db)

  const picked = path.join(root, 'home', 'Best Leaf.pt')
  writeFileSync(picked, 'weights')
  // Stands in for Python: the picker gives `picked`, the Trash is a folder.
  const python = { picked: picked as string | null, trashWorks: true }
  const run: Runner = async (_file, args) => {
    const [operation, , id] = args.slice(args.indexOf('file_manager.model_files') + 1)
    if (operation === 'pick') return { ok: true, stdout: JSON.stringify({ status: 'ok', value: python.picked }) }
    if (!python.trashWorks) return { ok: true, stdout: JSON.stringify({ status: 'error', message: 'No trash. Nothing was deleted.' }) }
    renameSync(path.join(models, id), path.join(trash, id))
    return { ok: true, stdout: JSON.stringify({ status: 'ok', value: null }) }
  }
  const files = modelFiles(root, path.join(root, 'runs'), () => db, { run, freeBytes: async () => 1e12, ...options })
  const model = (id: string, info?: object) => {
    mkdirSync(path.join(models, id))
    writeFileSync(path.join(models, id, `${id}.pt`), 'w')
    if (info) writeFileSync(path.join(models, id, 'model.json'), JSON.stringify(info))
  }
  const choose = async () => (await files.choose()).file!.token
  const request = async (fields: object = {}) => ({ token: await choose(), name: 'Best Leaf', basedOn: 'yolo11n', trusted: true, ...fields })
  const listing = () => readdirSync(models).sort()
  return { root, models, trash, db, files, python, picked, model, choose, request, listing }
}

test('an import makes a new trained model with a unique id and leaves the file where it was', async () => {
  const t = setup()
  const { file } = await t.files.choose()
  assert.deepEqual({ ...file, token: '' }, { token: '', name: 'Best Leaf.pt', bytes: 7 })
  const first = await t.files.importModel(await t.request())
  const second = await t.files.importModel(await t.request())
  const third = await t.files.importModel(await t.request({ name: 'YOLO11n' }))
  const reserved = await t.files.importModel(await t.request({ name: 'Import' }))
  const symbols = await t.files.importModel(await t.request({ name: '葉' }))
  assert.deepEqual([first, second, third, reserved, symbols].map((entry) => entry.id),
    ['best-leaf', 'best-leaf-2', 'yolo11n-2', 'import-2', 'model'])
  assert.equal(readFileSync(path.join(t.models, 'best-leaf', 'best-leaf.pt'), 'utf8'), 'weights')
  assert.equal(readFileSync(t.picked, 'utf8'), 'weights')
  const info = modelInfoSchema.parse(JSON.parse(readFileSync(path.join(t.models, 'best-leaf', 'model.json'), 'utf8')))
  assert.deepEqual([info.name, info.kind, info.basedOn, info.type, info.support], ['Best Leaf', 'trained', 'yolo11n', 'detection', undefined])
  assert.ok(t.listing().every((name) => !name.startsWith('.')))
})

test('an import needs trust, a detection base and a token that was given out, once', async () => {
  const t = setup()
  await assert.rejects(t.files.importModel(await t.request({ trusted: false })), { status: 400 })
  await assert.rejects(t.files.importModel(await t.request({ basedOn: 'sorter' })), { status: 422 })
  await assert.rejects(t.files.importModel(await t.request({ basedOn: 'missing' })), { status: 422 })
  await assert.rejects(t.files.importModel(await t.request({ token: 'made-up' })), { status: 404 })
  const request = await t.request()
  await t.files.importModel(request)
  await assert.rejects(t.files.importModel(request), { status: 404 })
  assert.deepEqual(t.listing(), ['best-leaf'])
})

test('only an ordinary .pt file of a sane size can be chosen or copied', async () => {
  const t = setup({ maxImportBytes: 10 })
  t.python.picked = null
  assert.deepEqual(await t.files.choose(), { file: null })

  const home = path.dirname(t.picked)
  writeFileSync(path.join(home, 'notes.txt'), 'x')
  writeFileSync(path.join(home, 'big.pt'), 'x'.repeat(11))
  writeFileSync(path.join(home, 'empty.pt'), '')
  symlinkSync(path.join(home, 'notes.txt'), path.join(home, 'sneaky.pt'))
  mkdirSync(path.join(home, 'folder.pt'))
  for (const [name, status] of [['notes.txt', 422], ['big.pt', 413], ['empty.pt', 422], ['sneaky.pt', 422], ['folder.pt', 422], ['gone.pt', 404]] as const) {
    t.python.picked = path.join(home, name)
    await assert.rejects(t.files.choose(), { status }, name)
  }

  // Changed between choosing and importing.
  t.python.picked = t.picked
  const grown = await t.request()
  writeFileSync(t.picked, 'weights+1')
  await assert.rejects(t.files.importModel(grown), { status: 409 })
  writeFileSync(t.picked, 'weights')
  const swapped = await t.request()
  renameSync(t.picked, `${t.picked}.old`)
  symlinkSync(`${t.picked}.old`, t.picked)
  await assert.rejects(t.files.importModel(swapped), { status: 409 })
  assert.deepEqual(t.listing(), [])
})

test('an import without room on the disk leaves nothing, and can be tried again', async () => {
  let room = 0
  const t = setup({ freeBytes: async () => room })
  const request = await t.request()
  await assert.rejects(t.files.importModel(request), { status: 507 })
  assert.deepEqual(t.listing(), [])
  room = 1e12
  assert.deepEqual(await t.files.importModel(request), { id: 'best-leaf' })
})

test('renaming changes only the name, and only where there is a model.json', () => {
  const t = setup()
  t.model('mine', { id: 'mine', name: 'Old', extra: 1 })
  t.model('yolo11n')
  assert.deepEqual(t.files.rename('mine', { name: '  New  ' }), { id: 'mine', name: 'New' })
  assert.deepEqual(JSON.parse(readFileSync(path.join(t.models, 'mine', 'model.json'), 'utf8')), { id: 'mine', name: 'New', extra: 1 })
  assert.deepEqual(readdirSync(path.join(t.models, 'mine')).sort(), ['mine.pt', 'model.json'])
  assert.throws(() => t.files.rename('mine', { name: ' ' }), { status: 400 })
  assert.throws(() => t.files.rename('yolo11n', { name: 'x' }), { status: 409 })
  assert.throws(() => t.files.rename('nothing', { name: 'x' }), { status: 404 })
  assert.throws(() => t.files.rename('../models', { name: 'x' }), { status: 400 })
})

test('usage names the projects and counts the runs, and an active run blocks removal', async () => {
  const t = setup()
  t.model('mine', { id: 'mine', name: 'Mine' })
  const project = t.db.create({ name: 'Leaves', modelIds: ['mine'], directories: [] }).id
  t.db.create({ name: 'Other', modelIds: [], directories: [] })
  const run = (id: string) => {
    t.db.recordRun(project, {
      id, createdAt: new Date().toISOString(), datasetName: 'd', modelRevision: 'abc', exportId: 'e',
      modelId: 'mine', epochs: 1, imageSize: 640, batch: 1, device: 'auto', seed: 1,
    })
    const folder = path.join(t.root, 'runs', id)
    mkdirSync(folder, { recursive: true })
    writeFileSync(path.join(folder, 'config.json'), '{}')
    return folder
  }
  const old = run('old')
  writeFileSync(path.join(old, 'status.json'), JSON.stringify({
    state: 'completed', startedAt: new Date().toISOString(), finishedAt: null, updatedAt: new Date().toISOString(),
    epoch: 1, device: 'cpu', metrics: [], error: null, versions: {}, best: null,
  }))
  const expected = { projects: [{ id: project, name: 'Leaves' }], runs: 1, active: false }
  assert.deepEqual(t.files.usage('mine'), expected)

  // Just set up and not yet reporting: it counts as running.
  const fresh = run('fresh')
  assert.deepEqual(t.files.usage('mine'), { ...expected, runs: 2, active: true })
  await assert.rejects(t.files.remove('mine'), { status: 409 })
  await rm(fresh, { recursive: true })
})

test('removing moves the folder to the Trash', async () => {
  const forgotten: string[] = []
  const t = setup({ forgetDownload: (id) => forgotten.push(id) })
  t.model('mine', { id: 'mine', name: 'Mine' })
  await t.files.remove('mine')
  assert.deepEqual(t.listing(), [])
  assert.ok(existsSync(path.join(t.trash, 'mine', 'mine.pt')))
  assert.deepEqual(forgotten, ['mine'])
  await assert.rejects(t.files.remove('mine'), { status: 404 })
})

test('removal is refused when it would break something, and nothing is ever deleted', async () => {
  let downloading = true
  const t = setup({ downloading: () => downloading })
  t.model('parent', { id: 'parent', name: 'Parent' })
  t.model('child', { id: 'child', name: 'Child', basedOn: 'parent' })
  t.model('yolo11n')
  t.model('derived', { id: 'derived', name: 'Derived', basedOn: 'yolo11n' })
  await assert.rejects(t.files.remove('child'), /being downloaded/)
  downloading = false
  await assert.rejects(t.files.remove('parent'), /Child/)

  t.python.trashWorks = false
  await assert.rejects(t.files.remove('child'), /Nothing was deleted/)
  assert.ok(existsSync(path.join(t.models, 'child', 'child.pt')))
  assert.equal(t.files.isRemoving('child'), false)
  t.python.trashWorks = true

  // The catalog describes this one too, so the model trained from it keeps working.
  await t.files.remove('yolo11n')

  symlinkSync(path.join(t.models, 'parent'), path.join(t.models, 'linked'))
  await assert.rejects(t.files.remove('linked'), { status: 403 })
  for (const bad of ['..', '.', 'a/b', '']) await assert.rejects(t.files.remove(bad), { status: 400 }, bad)
  assert.ok(existsSync(path.join(t.models, 'parent', 'parent.pt')))
})

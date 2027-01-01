import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { managedDirectoryId, managedDirectoryPath } from '@scope/shared/managedDataSchema'
import { loadConfig } from '../src/config.ts'
import { datasetImports } from '../src/DatasetImports.ts'
import { deliveryExport } from '../src/DeliveryExport.ts'
import { kaggleAdapter } from '../src/KaggleAdapter.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { storageService } from '../src/StorageService.ts'
import { workspaceHost } from '../src/WorkspaceHost.ts'

const root = path.resolve(import.meta.dirname, '..', '..')
const venvPython = path.join(root, '.venv', 'bin', 'python')
const hasPython = existsSync(venvPython)

const base = realpathSync(await mkdtemp(path.join(tmpdir(), 'scope-plan19-')))
const closing: (() => Promise<void> | void)[] = []
after(async () => {
  for (const close of closing) await close()
  await rm(base, { recursive: true, force: true })
})

function makePng(filePath: string, size: [number, number] = [100, 100], color: [number, number, number] = [20, 120, 40]) {
  mkdirSync(path.dirname(filePath), { recursive: true })
  execFileSync(venvPython, ['-c', `
from PIL import Image
Image.new('RGB', (${size[0]}, ${size[1]}), (${color[0]}, ${color[1]}, ${color[2]})).save(${JSON.stringify(filePath)})
`])
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

async function waitJob(service: ReturnType<typeof datasetImports>, projectId: string, jobId: string) {
  for (let i = 0; i < 120; i++) {
    const job = service.listJobs(projectId).find((j) => j.id === jobId)
    if (job && job.state !== 'running' && job.state !== 'cancelling') return job
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('Job timed out')
}

test('Plan 19.1–19.2: Trash removal, linked migration, derived dataset double-process guard, save in project, and file rename', {
  skip: !hasPython && 'no .venv python',
}, async () => {
  const ws = path.join(base, 'ws-192')
  const dbPath = path.join(ws, 'projects.sqlite')
  const linkedDir = path.join(base, 'linked-photos')
  mkdirSync(ws, { recursive: true })
  const fpA = makePng(path.join(linkedDir, 'a.png'), [100, 100], [10, 130, 30])
  const fpB = makePng(path.join(linkedDir, 'b.png'), [100, 100], [30, 90, 130])

  const db = new ProjectRepository(dbPath)
  const project = db.create({
    name: 'Plan 19 Project',
    modelIds: [],
    directories: [{ id: 'ext-1', path: linkedDir, access: 'read' }],
    defaultImageDirectoryId: 'ext-1',
  })
  const classes = [{ id: 'c1', name: 'Leaf', color: '#00805a' }]
  db.saveAnnotations({ projectId: project.id, directoryId: 'ext-1', directoryPath: linkedDir, name: 'a.png' },
    { fingerprint: fpA, sourceRevision: 'r1', width: 100, height: 100 },
    { revision: 0, fingerprint: fpA, classes, boxes: [{ id: 'b1', classId: 'c1', x: 0.1, y: 0.1, width: 0.4, height: 0.4 }], reviewed: true })
  db.saveAnnotations({ projectId: project.id, directoryId: 'ext-1', directoryPath: linkedDir, name: 'b.png' },
    { fingerprint: fpB, sourceRevision: 'r2', width: 100, height: 100 },
    { revision: 1, fingerprint: fpB, classes, boxes: [], reviewed: true })
  db.saveGraph(project.id, {
    revision: 0,
    content: {
      activeFlowId: 'f1',
      flows: [{
        id: 'f1', name: 'Main', viewport: { x: 0, y: 0, zoom: 1 }, edges: [],
        nodes: [{ id: 'n1', type: 'graphNode', position: { x: 0, y: 0 }, data: { kind: 'directory', refId: 'ext-1' } }],
      }],
    },
  })
  db.rememberFolder({ projectId: project.id, directoryId: 'ext-1', directoryPath: linkedDir }, linkedDir)
  const cropRecipe = db.createRecipe(project.id, {
    name: 'Crop right',
    steps: [{ op: 'crop', enabled: true, params: { x1: 25, y1: 0, x2: 100, y2: 100 } }],
  })
  db.close()

  const trashed: [string, string][] = []
  const service = datasetImports(root, ws, dbPath, {
    trashDataset: async (dir, id) => {
      trashed.push([dir, id])
      rmSync(path.join(dir, id), { recursive: true, force: true })
    },
  })
  closing.push(() => service.close())

  // 1. Copy linked external folder into project and remap annotations, default dir, and graph node!
  const migJob = service.migrateLinked(project.id, { directoryId: 'ext-1', name: 'Migrated Leaves', removeLink: true })
  assert.equal((await waitJob(service, project.id, migJob.id)).state, 'completed')
  const migratedDs = service.listDatasets(project.id)[0]
  assert.equal(migratedDs.name, 'Migrated Leaves')

  // Remove the original external folder completely!
  rmSync(linkedDir, { recursive: true, force: true })
  assert.equal(existsSync(linkedDir), false)

  const checkDb = new ProjectRepository(dbPath, { create: false })
  try {
    const updatedProj = checkDb.list().find((p) => p.id === project.id)!
    assert.equal(updatedProj.directories.length, 0)
    assert.equal(updatedProj.defaultImageDirectoryId, managedDirectoryId(migratedDs.id))
    assert.equal(checkDb.graph(project.id).content?.flows[0].nodes[0].data.refId, managedDirectoryId(migratedDs.id))
    assert.equal(checkDb.annotations(
      { projectId: project.id, directoryId: managedDirectoryId(migratedDs.id), directoryPath: managedDirectoryPath(migratedDs.id), name: 'a.png' },
      { fingerprint: fpA, sourceRevision: 'r1', width: 100, height: 100 },
    ).boxes.length, 1)

    // 2. Rename dataset & rename indexed file while keeping annotations intact!
    const renamedDs = service.renameDataset(project.id, migratedDs.id, { name: 'Renamed Leaves' })
    assert.equal(renamedDs.name, 'Renamed Leaves')
    const fileA = service.listFiles(project.id, migratedDs.id).find((f) => f.relPath === 'a.png')!
    const renamedFile = service.renameDatasetFile(project.id, migratedDs.id, fileA.id, { newName: 'leaf_alpha.png' })
    assert.equal(renamedFile.relPath, 'leaf_alpha.png')
    assert.equal(existsSync(path.join(service.datasetFilesDir(project.id, migratedDs.id), 'leaf_alpha.png')), true)
    assert.equal(checkDb.annotations(
      { projectId: project.id, directoryId: managedDirectoryId(migratedDs.id), directoryPath: managedDirectoryPath(migratedDs.id), name: 'leaf_alpha.png' },
      { fingerprint: fpA, sourceRevision: 'r1', width: 100, height: 100 },
    ).boxes.length, 1)

    // 3. Create derived processed dataset (crop 25..100 -> 75x100) and verify double-process guard!
    const deriveJob = service.startDerived(project.id, {
      sourceDatasetId: migratedDs.id, recipeId: cropRecipe.id, recipeRevision: cropRecipe.revision, name: 'Cropped Leaves',
    })
    assert.equal((await waitJob(service, project.id, deriveJob.id)).state, 'completed')
    const derivedDs = service.listDatasets(project.id).find((d) => d.name === 'Cropped Leaves')!
    assert.equal(derivedDs.sourceKind, 'derived')
    assert.equal(derivedDs.parentDatasetId, migratedDs.id)
    assert.equal(derivedDs.recipeId, cropRecipe.id)
    assert.equal(derivedDs.recipeRevision, 1)

    const derivedFilesRoot = service.datasetFilesDir(project.id, derivedDs.id)
    const sizeOut = execFileSync(venvPython, ['-c', `
from PIL import Image
print(*Image.open(${JSON.stringify(path.join(derivedFilesRoot, 'leaf_alpha.png'))}).size)
`]).toString().trim()
    assert.equal(sizeOut, '75 100')

    // Delivery export: double-processing the derived dataset with the same recipe is refused (409)!
    const deliv = deliveryExport(root)
    const grantMap = {
      g1: { root: derivedFilesRoot, path: managedDirectoryPath(derivedDs.id), recursive: true },
    }
    const preview = await deliv.preview(checkDb, {
      project: project.id,
      sources: [{ directory: managedDirectoryId(derivedDs.id), grant: 'g1' }],
      content: 'images',
      recipe: null,
      folderName: 'cropped-delivery',
      layout: 'flat',
      pattern: '{stem}',
      startIndex: 1,
      padding: 4,
    }, (id) => grantMap[id as keyof typeof grantMap])

    assert.throws(() => deliv.prepare(checkDb, {
      project: project.id,
      sources: [{ directory: managedDirectoryId(derivedDs.id), grant: 'g1' }],
      content: 'images',
      recipe: { id: cropRecipe.id, revision: cropRecipe.revision },
      folderName: 'cropped-delivery',
      layout: 'flat',
      pattern: '{stem}',
      startIndex: 1,
      padding: 4,
      target: { kind: 'project' },
      expectedItems: preview.items.map((i) => ({
        directory: i.directory, name: i.sourceName, fingerprint: i.fingerprint, outStem: i.outStem, outSubdir: i.outSubdir,
      })),
    }, (id) => grantMap[id as keyof typeof grantMap], undefined, ws), { status: 409 })

    // Delivery export with target: { kind: 'project' } and recipe: null saves under <workspace>/projects/<id>/processed/!
    const runDelivery = deliv.prepare(checkDb, {
      project: project.id,
      sources: [{ directory: managedDirectoryId(derivedDs.id), grant: 'g1' }],
      content: 'images',
      recipe: null,
      folderName: 'cropped-delivery',
      layout: 'flat',
      pattern: '{stem}',
      startIndex: 1,
      padding: 4,
      target: { kind: 'project' },
      expectedItems: preview.items.map((i) => ({
        directory: i.directory, name: i.sourceName, fingerprint: i.fingerprint, outStem: i.outStem, outSubdir: i.outSubdir,
      })),
    }, (id) => grantMap[id as keyof typeof grantMap], undefined, ws)
    const delivered = await runDelivery()
    assert.equal(delivered.target, 'project')
    assert.ok(delivered.path?.startsWith(path.join(ws, 'projects', project.id, 'processed')))
    assert.equal(existsSync(path.join(delivered.path!, 'images', 'leaf_alpha.png')), true)

    // 4. Trash removal calls trashDataset and blocks when busy!
    await assert.rejects(() => service.removeDataset(project.id, derivedDs.id, 'Busy training'), { status: 409 })
    await service.removeDataset(project.id, derivedDs.id)
    assert.equal(trashed.length, 1)
    assert.equal(trashed[0][1], derivedDs.id)
  } finally {
    checkDb.close()
  }
})

test('Plan 19.3: storage summary, safe workspace relocation, and verified portable project archive round-trip', {
  skip: !hasPython && 'no .venv python',
}, async () => {
  const fakeAppRoot = path.join(base, 'app-root-193')
  mkdirSync(fakeAppRoot, { recursive: true })
  const config = loadConfig({ SCOPE_ROOT: fakeAppRoot })
  const host = workspaceHost(config, () => [])
  closing.push(() => host.close())
  assert.equal(host.status().state, 'ready')

  const db = new ProjectRepository(host.config().database, { create: false })
  const project = db.create({ name: 'Portable Tea', modelIds: [], directories: [] })
  db.close()

  // Import a real managed dataset with an annotation into workspace 1.
  const srcDir = path.join(base, 'portable-src')
  const fp = makePng(path.join(srcDir, 'nested', 'leaf.png'), [60, 40], [10, 150, 50])
  const dsService = datasetImports(root, host.config().workspaceRoot, host.config().database)
  closing.push(() => dsService.close())
  const scan = await dsService.scanLocalFolder(srcDir)
  assert.ok(!('cancelled' in scan))
  const job = dsService.startLocal(project.id, { token: scan.token, name: 'Nested Leaves' })
  assert.equal((await waitJob(dsService, project.id, job.id)).state, 'completed')
  const ds = dsService.listDatasets(project.id)[0]

  const db2 = new ProjectRepository(host.config().database, { create: false })
  db2.saveAnnotations(
    { projectId: project.id, directoryId: managedDirectoryId(ds.id), directoryPath: managedDirectoryPath(ds.id), name: 'nested/leaf.png' },
    { fingerprint: fp, sourceRevision: '1', width: 60, height: 40 },
    { revision: 0, fingerprint: fp, classes: [{ id: 'c1', name: 'Leaf', color: '#00805a' }], boxes: [{ id: 'b1', classId: 'c1', x: 0.2, y: 0.2, width: 0.5, height: 0.5 }], reviewed: true },
  )
  db2.close()

  // Override config.root so Python runs from the real repo root while workspace lives in fakeAppRoot.
  const storageHost = { ...host, config: () => ({ ...host.config(), root }) }
  const storage = storageService(storageHost, () => undefined)
  closing.push(() => storage.close())

  // 1. Storage summary reports workspace and per-project usage.
  const summary = storage.usageSummary()
  assert.ok(summary.databaseBytes > 0)
  assert.ok(summary.freeBytes > 0)
  const projUsage = summary.projects.find((p) => p.id === project.id)!
  assert.equal(projUsage.datasetCount, 1)
  assert.ok(projUsage.datasetsBytes > 0)

  // 2. Pack portable archive (.scope-project.zip).
  const exported = await storage.buildPortableArchive(project.id)
  assert.equal(exported.datasetCount, 1)
  assert.equal(exported.fileCount, 1)
  const archiveFile = storage.getArchive(exported.archiveId)!.filePath
  assert.equal(existsSync(archiveFile), true)

  // 3. Move workspace to a brand-new location and verify original stays intact!
  const moveParent = path.join(base, 'moved-parent')
  mkdirSync(moveParent, { recursive: true })
  const oldWs = host.config().workspaceRoot
  const moved = await storage.moveWorkspace(moveParent)
  assert.equal(moved.path, path.join(moveParent, 'scope-workspace'))
  assert.equal(existsSync(oldWs), true)
  assert.equal(existsSync(path.join(moved.path!, 'projects.sqlite')), true)
  assert.equal(existsSync(path.join(moved.path!, 'projects', project.id, 'datasets', ds.id, 'files', 'nested', 'leaf.png')), true)

  // 4. Restore the portable archive into a completely fresh disposable workspace (at another path, old source deleted)!
  rmSync(srcDir, { recursive: true, force: true })
  const freshRoot = path.join(base, 'fresh-app-root')
  mkdirSync(freshRoot, { recursive: true })
  const freshConfig = loadConfig({ SCOPE_ROOT: freshRoot })
  const freshHost = workspaceHost(freshConfig, () => [])
  closing.push(() => freshHost.close())
  assert.equal(freshHost.status().state, 'ready')
  const freshStorage = storageService({ ...freshHost, config: () => ({ ...freshHost.config(), root }) }, () => undefined)
  closing.push(() => freshStorage.close())

  const restored = await freshStorage.importPortableArchive(archiveFile)
  assert.equal(restored.projectName, 'Portable Tea')
  assert.equal(restored.datasetsRestored, 1)
  assert.equal(restored.filesRestored, 1)

  const freshDb = new ProjectRepository(freshHost.config().database, { create: false })
  try {
    const restoredDatasets = freshDb.datasets(restored.projectId)
    assert.equal(restoredDatasets.length, 1)
    const rds = restoredDatasets[0]
    assert.equal(existsSync(path.join(freshHost.config().workspaceRoot, 'projects', restored.projectId, 'datasets', rds.id, 'files', 'nested', 'leaf.png')), true)
    const restoredAnn = freshDb.annotations(
      { projectId: restored.projectId, directoryId: managedDirectoryId(rds.id), directoryPath: managedDirectoryPath(rds.id), name: 'nested/leaf.png' },
      { fingerprint: fp, sourceRevision: '1', width: 60, height: 40 },
    )
    assert.equal(restoredAnn.reviewed, true)
    assert.equal(restoredAnn.boxes.length, 1)
  } finally {
    freshDb.close()
  }

  // Corrupted archive fails cleanly without touching existing projects.
  const corruptZip = path.join(base, 'corrupt.zip')
  writeFileSync(corruptZip, 'not a zip file')
  await assert.rejects(() => freshStorage.importPortableArchive(corruptZip))
})

test('Plan 19.1 Kaggle testConnection verifies reachability without leaking secrets', async () => {
  const SECRET = 'never-leak-token'
  const adapter = kaggleAdapter({
    env: { KAGGLE_API_TOKEN: SECRET },
    fetchImpl: async () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } }),
  })
  const res = await adapter.testConnection()
  assert.equal(res.verified, true)
  assert.equal(res.reachable, true)
  assert.equal(JSON.stringify(res).includes(SECRET), false)
})

test('opt-in live Kaggle smoke test (set SCOPE_LIVE_KAGGLE=1 to run)', {
  skip: process.env.SCOPE_LIVE_KAGGLE !== '1' && 'opt-in live network test',
}, async () => {
  const adapter = kaggleAdapter()
  const reply = await adapter.search({ search: 'iris', page: 1, sortBy: 'hottest', license: 'all', maxSizeMb: 50 })
  assert.ok(reply.datasets.length > 0)
})

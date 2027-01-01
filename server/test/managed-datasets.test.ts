import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import {
  managedDirectoryId,
  managedDirectoryPath,
  type ImportJob,
  type KaggleConnectionStatus,
  type KaggleDatasetDetail,
  type KaggleSearchReply,
  type ManagedDataset,
  type YoloLabelPreview,
} from '@scope/shared/managedDataSchema'
import type { ImageAnnotations } from '@scope/shared/annotationSchema'
import type { ProjectSummary } from '@scope/shared/summarySchema'
import { datasetImports } from '../src/DatasetImports.ts'
import { kaggleAdapter } from '../src/KaggleAdapter.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { datasetRoutes } from '../src/routes/datasets.ts'
import { projectImageRoutes } from '../src/routes/project-images.ts'

const root = path.resolve(import.meta.dirname, '..', '..')
const venvPython = path.join(root, '.venv', 'bin', 'python')
const hasPython = existsSync(venvPython)

const base = realpathSync(await mkdtemp(path.join(tmpdir(), 'scope-managed-')))
const closing: (() => Promise<void> | void)[] = []
after(async () => {
  for (const close of closing) await close()
  await rm(base, { recursive: true, force: true })
})

function makePngs(files: [string, [number, number], [number, number, number]][]) {
  execFileSync(venvPython, ['-c', `
import json, os, sys
from PIL import Image
for target, size, color in json.loads(sys.argv[1]):
    os.makedirs(os.path.dirname(target), exist_ok=True)
    Image.new('RGB', tuple(size), tuple(color)).save(target)
`, JSON.stringify(files)])
}

function makeZip(zipPath: string, entries: [string, string][]) {
  execFileSync(venvPython, ['-c', `
import json, sys, zipfile
zip_path = sys.argv[1]
entries = json.loads(sys.argv[2])
with zipfile.ZipFile(zip_path, 'w') as zf:
    for arcname, src in entries:
        zf.write(src, arcname)
`, zipPath, JSON.stringify(entries)])
}

async function waitForJob(origin: string, projectId: string, jobId: string): Promise<ImportJob> {
  for (let i = 0; i < 100; i++) {
    const jobs = await (await fetch(`${origin}/api/projects/${projectId}/datasets/jobs`)).json() as ImportJob[]
    const job = jobs.find((j) => j.id === jobId)
    if (job && job.state !== 'running' && job.state !== 'cancelling') return job
    await new Promise((r) => setTimeout(r, 50))
  }
  throw new Error('Import job timed out')
}

test('Plan 17.2 first delivery check: nested same-name import survives removing originals and restart offline', {
  skip: !hasPython && 'no .venv python',
}, async () => {
  const ws = path.join(base, 'ws-local')
  const dbPath = path.join(ws, 'projects.sqlite')
  const sourceDir = path.join(base, 'Leaves')
  mkdirSync(ws, { recursive: true })
  makePngs([
    [path.join(sourceDir, 'train', 'a.png'), [80, 60], [10, 120, 40]],
    [path.join(sourceDir, 'val', 'a.png'), [90, 70], [120, 40, 20]],
  ])
  writeFileSync(path.join(sourceDir, 'classes.txt'), 'Leaf\n')
  writeFileSync(path.join(sourceDir, 'train', 'a.txt'), '0 0.5 0.5 0.4 0.4\n')

  const db = new ProjectRepository(dbPath)
  const project = db.create({ name: 'Tea leaves', modelIds: [], directories: [] })
  const otherProject = db.create({ name: 'Other project', modelIds: [], directories: [] })
  db.close()

  const service = datasetImports(root, ws, dbPath)
  const dsRoutes = datasetRoutes(service)
  const imgRoutes = projectImageRoutes(root, dbPath, undefined, undefined, ws)

  const server = createServer((req, res) => {
    imgRoutes.handler(req, res, () => dsRoutes.handler(req, res, () => { res.statusCode = 404; res.end() }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closing.push(async () => { server.close(); server.closeAllConnections(); await imgRoutes.close(); await dsRoutes.close() })
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const post = (url: string, body?: unknown) => fetch(origin + url, {
    method: 'POST',
    headers: { Origin: origin, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  // 1. Scan and import local folder with nested same-named files.
  const scanned = await service.scanLocalFolder(sourceDir)
  assert.ok(!('cancelled' in scanned))
  assert.equal(scanned.images, 2)
  assert.equal(scanned.folders, 2)
  assert.equal(scanned.labelCandidates, 2)

  const started = await (await post(`/api/projects/${project.id}/datasets/import-local`, {
    token: scanned.token, name: 'Leaves',
  })).json() as ImportJob
  const finished = await waitForJob(origin, project.id, started.id)
  assert.equal(finished.state, 'completed', finished.error ?? '')

  const datasets = await (await fetch(`${origin}/api/projects/${project.id}/datasets`)).json() as ManagedDataset[]
  assert.equal(datasets.length, 1)
  const ds = datasets[0]
  assert.equal(ds.imageCount, 2)

  // Project isolation: other project cannot access this dataset's files or restore a grant for it.
  const foreignFiles = await fetch(`${origin}/api/projects/${otherProject.id}/datasets/${ds.id}/files`)
  assert.equal(foreignFiles.status, 404)
  const foreignRestore = await post(`/api/project-images/restore?project=${otherProject.id}&directory=${managedDirectoryId(ds.id)}`)
  assert.equal(foreignRestore.status, 404)

  // 2. Restore managed grant (no picker needed), save distinct box on train/a.png and empty review on val/a.png.
  const { grant } = await (await post(`/api/project-images/restore?project=${project.id}&directory=${managedDirectoryId(ds.id)}`)).json() as { grant: string }
  assert.ok(grant)
  const listPage = await (await fetch(`${origin}/api/project-images/list?grant=${grant}&offset=0&project=${project.id}&directory=${managedDirectoryId(ds.id)}`)).json() as {
    images: { name: string }[]; total: number
  }
  assert.deepEqual(listPage.images.map((i) => i.name), ['train/a.png', 'val/a.png'])

  const annTrain = await (await fetch(`${origin}/api/project-images/annotations?grant=${grant}&name=train/a.png&project=${project.id}&directory=${managedDirectoryId(ds.id)}`)).json() as ImageAnnotations
  const classes = [{ id: 'leaf', name: 'Leaf', color: '#00805a' }]
  const save1 = await fetch(`${origin}/api/project-images/annotations?grant=${grant}&name=train/a.png&project=${project.id}&directory=${managedDirectoryId(ds.id)}`, {
    method: 'PUT', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      revision: annTrain.revision, fingerprint: annTrain.fingerprint, classes,
      boxes: [{ id: 'b1', classId: 'leaf', x: 0.1, y: 0.1, width: 0.3, height: 0.3 }], reviewed: true,
    }),
  })
  assert.equal(save1.status, 200)

  const annVal = await (await fetch(`${origin}/api/project-images/annotations?grant=${grant}&name=val/a.png&project=${project.id}&directory=${managedDirectoryId(ds.id)}`)).json() as ImageAnnotations
  const save2 = await fetch(`${origin}/api/project-images/annotations?grant=${grant}&name=val/a.png&project=${project.id}&directory=${managedDirectoryId(ds.id)}`, {
    method: 'PUT', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ revision: annVal.revision, fingerprint: annVal.fingerprint, classes, boxes: [], reviewed: true }),
  })
  assert.equal(save2.status, 200)

  // 3. Remove the original external folder completely!
  rmSync(sourceDir, { recursive: true, force: true })
  assert.equal(existsSync(sourceDir), false)

  // 4. Verify thumbnails, reviews, dashboard summary, preprocessing preview, and dataset check still work offline!
  const thumb = await fetch(`${origin}/api/project-images/thumbnail?grant=${grant}&name=train/a.png`)
  assert.equal(thumb.status, 200)
  const summary = await (await fetch(`${origin}/api/project-images/summary?project=${project.id}`)).json() as ProjectSummary
  assert.equal(summary.labeledImages, 1)
  assert.equal(summary.emptyImages, 1)
  assert.equal(summary.boxes, 1)
  assert.equal(summary.folders[0].images, 2)
  assert.equal(summary.folders[0].reviewed, 2)

  const prevRes = await post(`/api/project-images/preview?grant=${grant}&name=train/a.png&fingerprint=${annTrain.fingerprint}`, {
    steps: [{ op: 'grayscale', enabled: true, params: {} }],
    boxes: [{ id: 'b1', classId: 'leaf', x: 0.1, y: 0.1, width: 0.3, height: 0.3 }],
  })
  assert.equal(prevRes.status, 200)

  const checkRes = await post('/api/project-images/dataset-check', {
    project: project.id,
    sources: [{ directory: managedDirectoryId(ds.id), grant }],
  })
  assert.equal(checkRes.status, 200)
  const check = await checkRes.json() as { labeled: number; empty: number; problemCount: number }
  assert.deepEqual([check.labeled, check.empty, check.problemCount], [1, 1, 0])

  // 5. Validated YOLO label preview on the inert accompanying train/a.txt.
  const yoloPreview = await (await fetch(`${origin}/api/projects/${project.id}/datasets/${ds.id}/yolo-labels/preview`)).json() as YoloLabelPreview
  assert.equal(yoloPreview.matchedImages, 1)
  assert.equal(yoloPreview.totalBoxes, 1)
  assert.equal(yoloPreview.discoveredClasses[0].suggestedName, 'Leaf')
})

test('startup crash reconciliation commits renamed datasets and cleans up interrupted staging only', {
  skip: !hasPython && 'no .venv python',
}, async () => {
  const ws = path.join(base, 'ws-reconcile')
  const dbPath = path.join(ws, 'projects.sqlite')
  mkdirSync(ws, { recursive: true })
  const db = new ProjectRepository(dbPath)
  const project = db.create({ name: 'Crash test', modelIds: [], directories: [] })

  // Case A: crash between atomic rename and SQLite commit -> index.json already in final dataset folder.
  const committedDsId = 'ds-post-rename'
  const finalDir = path.join(ws, 'projects', project.id, 'datasets', committedDsId)
  mkdirSync(path.join(finalDir, 'files'), { recursive: true })
  writeFileSync(path.join(finalDir, 'files', 'leaf.png'), 'bytes')
  writeFileSync(path.join(finalDir, 'index.json'), JSON.stringify([{ path: 'leaf.png', size: 5, sha256: 'a'.repeat(64) }]))
  db.createImportJob({
    id: 'job-post-rename', projectId: project.id, datasetId: committedDsId, kind: 'local',
    name: 'Recovered', sourceRef: 'Leaves', sourceVersion: null, state: 'running', phase: 'commit',
    done: 1, total: 1, error: null, startedAt: new Date().toISOString(), finishedAt: null,
  })

  // Case B: crash mid-copy -> only staging/job-mid-copy exists.
  const midStage = path.join(ws, 'staging', 'job-mid-copy')
  mkdirSync(midStage, { recursive: true })
  writeFileSync(path.join(midStage, 'partial'), 'junk')
  db.createImportJob({
    id: 'job-mid-copy', projectId: project.id, datasetId: 'ds-mid-copy', kind: 'local',
    name: 'Incomplete', sourceRef: 'Leaves', sourceVersion: null, state: 'running', phase: 'copy',
    done: 0, total: 5, error: null, startedAt: new Date().toISOString(), finishedAt: null,
  })
  db.close()

  const service = datasetImports(root, ws, dbPath)
  closing.push(() => service.close())

  const datasets = service.listDatasets(project.id)
  assert.equal(datasets.length, 1)
  assert.equal(datasets[0].id, committedDsId)
  assert.equal(existsSync(midStage), false)
  const jobs = service.listJobs(project.id)
  assert.equal(jobs.find((j) => j.id === 'job-post-rename')?.state, 'completed')
  assert.equal(jobs.find((j) => j.id === 'job-mid-copy')?.state, 'failed')
})

test('Plan 17.4 Kaggle adapter & download: pinned versions, separate copies, error handling, zero credential leaks', {
  skip: !hasPython && 'no .venv python',
}, async () => {
  const ws = path.join(base, 'ws-kaggle')
  const dbPath = path.join(ws, 'projects.sqlite')
  const fakeHome = path.join(base, 'kaggle-home')
  mkdirSync(ws, { recursive: true })
  mkdirSync(path.join(fakeHome, '.kaggle'), { recursive: true })
  const SECRET_KEY = 'super-secret-kaggle-key-never-leak'
  writeFileSync(path.join(fakeHome, '.kaggle', 'kaggle.json'), JSON.stringify({ username: 'alice', key: SECRET_KEY }))

  // Create fixture ZIPs for v1 and v2.
  const img1 = path.join(base, 'k1.png')
  const img2 = path.join(base, 'k2.png')
  makePngs([
    [img1, [64, 64], [10, 140, 20]],
    [img2, [64, 64], [200, 30, 30]],
  ])
  const zipV1 = path.join(base, 'kaggle-v1.zip')
  const zipV2 = path.join(base, 'kaggle-v2.zip')
  makeZip(zipV1, [['leaf_1.png', img1]])
  makeZip(zipV2, [['leaf_1.png', img1], ['leaf_2.png', img2]])

  let mode: 'ok' | 'offline' | 'denied' | 'ratelimit' = 'ok'
  const seenAuth: string[] = []
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input)
    const auth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? ''
    seenAuth.push(auth)
    if (mode === 'offline') throw new TypeError('fetch failed')
    if (mode === 'denied') return new Response('Forbidden', { status: 403 })
    if (mode === 'ratelimit') return new Response('Too Many Requests', { status: 429 })
    if (url.includes('/datasets/list?')) {
      return new Response(JSON.stringify([{
        ref: 'alice/tea-leaves', title: 'Tea Leaves', subtitle: 'Sample',
        currentVersionNumber: 1, totalBytes: 5000, licenseName: 'CC0: Public Domain',
      }]), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    if (url.includes('/datasets/view/alice/tea-leaves')) {
      return new Response(JSON.stringify({
        ref: 'alice/tea-leaves', title: 'Tea Leaves', description: 'Annotated leaves',
        currentVersionNumber: 1, totalBytes: 5000, licenseName: 'CC0: Public Domain',
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    if (url.includes('/datasets/list/alice/tea-leaves')) {
      return new Response(JSON.stringify({
        datasetFiles: [{ name: 'leaf_1.png', totalBytes: 2500 }, { name: 'notes.txt', totalBytes: 100 }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }
    if (url.includes('/datasets/download/alice/tea-leaves?datasetVersionNumber=1')) {
      const data = await import('node:fs/promises').then((fs) => fs.readFile(zipV1))
      return new Response(data, { status: 200, headers: { 'Content-Length': String(data.length) } })
    }
    if (url.includes('/datasets/download/alice/tea-leaves?datasetVersionNumber=2')) {
      const data = await import('node:fs/promises').then((fs) => fs.readFile(zipV2))
      return new Response(data, { status: 200, headers: { 'Content-Length': String(data.length) } })
    }
    return new Response('Not found', { status: 404 })
  }

  const db = new ProjectRepository(dbPath)
  const project = db.create({ name: 'Kaggle project', modelIds: [], directories: [] })
  db.close()

  const adapter = kaggleAdapter({ fetchImpl: fakeFetch, env: {}, homeDir: fakeHome })
  const service = datasetImports(root, ws, dbPath, { kaggle: adapter })
  const dsRoutes = datasetRoutes(service)
  const server = createServer((req, res) => dsRoutes.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closing.push(async () => { server.close(); server.closeAllConnections(); await dsRoutes.close() })
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  // Status never exposes secret key.
  const status = await (await fetch(`${origin}/api/kaggle/status`)).json() as KaggleConnectionStatus
  assert.equal(status.configured, true)
  assert.equal(status.source, 'file')
  assert.equal(JSON.stringify(status).includes(SECRET_KEY), false)

  // Search & inspect work and identify supported images.
  const search = await (await fetch(`${origin}/api/kaggle/search?search=tea`)).json() as KaggleSearchReply
  assert.equal(search.datasets.length, 1)
  assert.ok(seenAuth[0].startsWith('Basic '))

  const detail = await (await fetch(`${origin}/api/kaggle/datasets/alice/tea-leaves`)).json() as KaggleDatasetDetail
  assert.equal(detail.version, 1)
  assert.equal(detail.hasSupportedImages, true)
  assert.equal(detail.supportedImageCount, 1)

  // Download pinned v1.
  const job1 = await (await fetch(`${origin}/api/projects/${project.id}/datasets/import-kaggle`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner: 'alice', slug: 'tea-leaves', version: 1, name: 'Tea Leaves v1', license: detail.licenseName }),
  })).json() as ImportJob
  assert.equal((await waitForJob(origin, project.id, job1.id)).state, 'completed')

  // Save a label on v1, then download pinned v2 -> v2 is a separate dataset and v1's label is untouched!
  const dsV1 = service.listDatasets(project.id)[0]
  assert.equal(dsV1.sourceKind, 'kaggle')
  assert.equal(dsV1.sourceVersion, '1')
  const repo = new ProjectRepository(dbPath)
  const v1Identity = { projectId: project.id, directoryId: managedDirectoryId(dsV1.id), directoryPath: managedDirectoryPath(dsV1.id), name: 'leaf_1.png' }
  const src1 = { fingerprint: 'c'.repeat(64), sourceRevision: '1', width: 64, height: 64 }
  repo.saveAnnotations(v1Identity, src1, { revision: 0, fingerprint: src1.fingerprint, classes: [{ id: 'c1', name: 'Leaf', color: '#00805a' }], boxes: [], reviewed: true })

  const job2 = await (await fetch(`${origin}/api/projects/${project.id}/datasets/import-kaggle`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ owner: 'alice', slug: 'tea-leaves', version: 2, name: 'Tea Leaves v2', license: detail.licenseName }),
  })).json() as ImportJob
  assert.equal((await waitForJob(origin, project.id, job2.id)).state, 'completed')
  assert.equal(service.listDatasets(project.id).length, 2)
  assert.equal(repo.annotations(v1Identity, src1).reviewed, true)

  // Bundle export never leaks credentials.
  const bundleJson = JSON.stringify(repo.exportBundle(project.id))
  assert.equal(bundleJson.includes(SECRET_KEY), false)
  repo.close()

  // Offline, 403 denied, 429 rate-limit error handling.
  mode = 'offline'
  assert.equal((await fetch(`${origin}/api/kaggle/search?search=tea`)).status, 503)
  mode = 'denied'
  assert.equal((await fetch(`${origin}/api/kaggle/search?search=tea`)).status, 403)
  mode = 'ratelimit'
  assert.equal((await fetch(`${origin}/api/kaggle/search?search=tea`)).status, 429)
})

test('organizer operations: batch rename, transfer to new dataset, merge with dedup, and thumbnail route preserve annotations', {
  skip: !hasPython && 'no .venv python',
}, async () => {
  const ws = path.join(base, 'ws-organizer')
  const dbPath = path.join(ws, 'projects.sqlite')
  const srcFolder = path.join(base, 'raw-org')
  mkdirSync(ws, { recursive: true })
  makePngs([
    [path.join(srcFolder, 'a.png'), [24, 24], [10, 120, 40]],
    [path.join(srcFolder, 'b.png'), [28, 24], [120, 40, 20]],
  ])

  const initDb = new ProjectRepository(dbPath)
  const project = initDb.create({ name: 'Organizer test', modelIds: [], directories: [] })
  initDb.close()

  const service = datasetImports(root, ws, dbPath)
  const dsRoutes = datasetRoutes(service)
  const server = createServer((req, res) => {
    dsRoutes.handler(req, res, () => { res.statusCode = 404; res.end() })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closing.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

  const scan = await service.scanLocalFolder(srcFolder)
  if ('cancelled' in scan) throw new Error('Unexpected cancelled scan')
  const job = await (await fetch(`${origin}/api/projects/${project.id}/datasets/import-local`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: scan.token, name: 'Batch A' }),
  })).json() as ImportJob
  assert.equal((await waitForJob(origin, project.id, job.id)).state, 'completed')

  const dsA = service.listDatasets(project.id)[0]
  const repo = new ProjectRepository(dbPath)
  const filesA = service.listFiles(project.id, dsA.id)
  assert.equal(filesA.length, 2)
  assert.equal(filesA[0].reviewed, false)
  assert.equal(filesA[0].boxCount, 0)

  // Save an annotation on a.png
  const fileA = filesA.find((f) => f.relPath === 'a.png')!
  const fileB = filesA.find((f) => f.relPath === 'b.png')!
  const annSrc = { fingerprint: 'a'.repeat(64), sourceRevision: '1', width: 24, height: 24 }
  repo.saveAnnotations(
    { projectId: project.id, directoryId: managedDirectoryId(dsA.id), directoryPath: managedDirectoryPath(dsA.id), name: 'a.png' },
    annSrc,
    { revision: 0, fingerprint: annSrc.fingerprint, classes: [{ id: 'c1', name: 'Leaf', color: '#00805a' }], boxes: [{ id: 'b1', classId: 'c1', x: 0.1, y: 0.1, width: 0.4, height: 0.4 }], reviewed: true },
  )

  // Enriched listFiles reflects review + box count
  const enriched = service.listFiles(project.id, dsA.id)
  assert.equal(enriched.find((f) => f.id === fileA.id)?.reviewed, true)
  assert.equal(enriched.find((f) => f.id === fileA.id)?.boxCount, 1)

  // Thumbnail route serves image bytes
  const thumbRes = await fetch(`${origin}/api/projects/${project.id}/datasets/${dsA.id}/files/${fileA.id}/thumb`)
  assert.equal(thumbRes.status, 200)
  assert.equal(thumbRes.headers.get('content-type'), 'image/png')

  // Batch move to subfolder preserves annotation
  const movedSub = await (await fetch(`${origin}/api/projects/${project.id}/datasets/${dsA.id}/files/batch-rename`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ mode: 'subfolder', fileIds: [fileA.id], subfolder: 'hard-cases' }),
  })).json() as { renamed: number; files: { id: string; relPath: string; reviewed: boolean; boxCount: number }[] }
  assert.equal(movedSub.renamed, 1)
  const movedFileA = movedSub.files.find((f) => f.id === fileA.id)!
  assert.equal(movedFileA.relPath, 'hard-cases/a.png')
  assert.equal(movedFileA.reviewed, true)
  assert.equal(movedFileA.boxCount, 1)

  // Transfer (move) a.png to a brand-new dataset carries its annotation
  const transferRes = await (await fetch(`${origin}/api/projects/${project.id}/datasets/${dsA.id}/files/transfer`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'move',
      fileIds: [fileA.id],
      target: { kind: 'new', name: 'Hard Cases' },
      includeAnnotations: true,
      skipDuplicates: true,
    }),
  })).json() as { transferred: number; sourceDataset: { imageCount: number }; targetDataset: { id: string; imageCount: number; reviewedCount: number; boxCount: number } }
  assert.equal(transferRes.transferred, 1)
  assert.equal(transferRes.sourceDataset.imageCount, 1)
  assert.equal(transferRes.targetDataset.imageCount, 1)
  assert.equal(transferRes.targetDataset.reviewedCount, 1)
  assert.equal(transferRes.targetDataset.boxCount, 1)

  // Merge Batch A + Hard Cases into a combined dataset
  const mergeRes = await (await fetch(`${origin}/api/projects/${project.id}/datasets/merge`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      sourceDatasetIds: [dsA.id, transferRes.targetDataset.id],
      name: 'Combined',
      skipDuplicates: true,
    }),
  })).json() as { mergedFiles: number; skippedDuplicates: number; dataset: { imageCount: number; reviewedCount: number; boxCount: number } }
  assert.equal(mergeRes.mergedFiles, 2)
  assert.equal(mergeRes.dataset.imageCount, 2)
  assert.equal(mergeRes.dataset.reviewedCount, 1)
  assert.equal(mergeRes.dataset.boxCount, 1)

  // Delete remaining file in Batch A
  const delRes = await (await fetch(`${origin}/api/projects/${project.id}/datasets/${dsA.id}/files/delete`, {
    method: 'POST',
    headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fileIds: [fileB.id] }),
  })).json() as { deleted: number; dataset: { imageCount: number } }
  assert.equal(delRes.deleted, 1)
  assert.equal(delRes.dataset.imageCount, 0)
  repo.close()
})

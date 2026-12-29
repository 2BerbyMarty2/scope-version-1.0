import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { execFileSync } from 'node:child_process'
import type { DeliveryPreview, DeliveryResult } from '@scope/shared/deliverySchema'
import type { ExportJob } from '@scope/shared/datasetSchema'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { projectImageRoutes } from '../src/routes/project-images.ts'

const root = path.resolve(import.meta.dirname, '..', '..')
const venvPython = path.join(root, '.venv', 'bin', 'python')
const hasPython = existsSync(venvPython)

const base = await mkdtemp(path.join(tmpdir(), 'scope-delivery-route-'))
const closing: (() => Promise<void> | void)[] = []
after(async () => {
  for (const close of closing) await close()
  await rm(base, { recursive: true, force: true })
})

test('delivery preview, folder export and streamed ZIP download work end to end', { skip: !hasPython && 'no .venv python' }, async () => {
  const photos = realpathSync(mkdirSync(path.join(base, 'photos'), { recursive: true }) ? path.join(base, 'photos') : path.join(base, 'photos'))
  const dest = realpathSync(mkdirSync(path.join(base, 'dest'), { recursive: true }) ? path.join(base, 'dest') : path.join(base, 'dest'))
  const dbPath = path.join(base, 'projects.sqlite')

  // Generate two real PNG files via Pillow.
  execFileSync(venvPython, ['-c', `
from PIL import Image
Image.new('RGB', (80, 60), (10, 120, 40)).save(${JSON.stringify(path.join(photos, 'one.png'))})
Image.new('RGB', (80, 60), (40, 80, 120)).save(${JSON.stringify(path.join(photos, 'two.png'))})
`])
  const fp1 = createHash('sha256').update(readFileSync(path.join(photos, 'one.png'))).digest('hex')
  const fp2 = createHash('sha256').update(readFileSync(path.join(photos, 'two.png'))).digest('hex')

  const db = new ProjectRepository(dbPath)
  const project = db.create({ name: 'Delivery test', modelIds: [], directories: [{ id: 'src', path: photos, access: 'read' }] })
  const classes = [{ id: 'leaf', name: 'Leaf', color: '#00805a' }]
  db.saveAnnotations({ projectId: project.id, directoryId: 'src', directoryPath: photos, name: 'one.png' },
    { fingerprint: fp1, sourceRevision: '1', width: 80, height: 60 },
    { revision: 0, fingerprint: fp1, classes, boxes: [{ id: 'b1', classId: 'leaf', x: 0.1, y: 0.1, width: 0.4, height: 0.4 }], reviewed: true })
  db.saveAnnotations({ projectId: project.id, directoryId: 'src', directoryPath: photos, name: 'two.png' },
    { fingerprint: fp2, sourceRevision: '1', width: 80, height: 60 },
    { revision: 1, fingerprint: fp2, classes, boxes: [], reviewed: true })
  db.rememberFolder({ projectId: project.id, directoryId: 'src', directoryPath: photos }, photos)
  db.close()

  const routes = projectImageRoutes(root, dbPath)
  const server = createServer((req, res) => routes.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  closing.push(async () => { server.close(); server.closeAllConnections(); await routes.close() })
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const post = (url: string, body?: unknown) => fetch(origin + url, {
    method: 'POST',
    headers: { Origin: origin, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  // Restore remembered read grant.
  const restored = await (await post(`/api/project-images/restore?project=${project.id}&directory=src`)).json() as { grant: string }
  assert.ok(restored.grant)

  const previewRes = await post('/api/project-images/delivery-preview', {
    project: project.id,
    sources: [{ directory: 'src', grant: restored.grant }],
    content: 'both',
    recipe: null,
    folderName: 'tea-leaves',
    layout: 'flat',
    pattern: 'leaf_{index:04}',
    startIndex: 1,
    padding: 4,
  })
  assert.equal(previewRes.status, 200)
  const preview = await previewRes.json() as DeliveryPreview
  assert.equal(preview.valid, true)
  assert.equal(preview.includedCount, 2)
  assert.equal(preview.labeledCount, 1)
  assert.equal(preview.emptyCount, 1)

  // Start ZIP delivery job and wait for completion.
  const startRes = await post('/api/exports/deliveries', {
    project: project.id,
    sources: [{ directory: 'src', grant: restored.grant }],
    content: 'both',
    recipe: null,
    folderName: 'tea-leaves',
    layout: 'flat',
    pattern: 'leaf_{index:04}',
    startIndex: 1,
    padding: 4,
    target: { kind: 'zip' },
    expectedItems: preview.items.map((item) => ({
      directory: item.directory, name: item.sourceName, fingerprint: item.fingerprint,
      outStem: item.outStem, outSubdir: item.outSubdir,
    })),
  })
  assert.equal(startRes.status, 202)
  let job = await startRes.json() as ExportJob<DeliveryResult>
  for (let i = 0; i < 60 && (job.state === 'running' || job.state === 'cancelling'); i++) {
    await new Promise((r) => setTimeout(r, 100))
    job = await (await fetch(`${origin}/api/exports/jobs/${job.id}`)).json() as ExportJob<DeliveryResult>
  }
  assert.equal(job.state, 'completed', job.error ?? '')
  assert.ok(job.result?.zipId)
  assert.equal(job.result.downloadName, 'tea-leaves-v1.zip')

  // Stream ZIP download and verify ZIP header signature (PK\x03\x04).
  const zipResponse = await fetch(`${origin}/api/exports/deliveries/${job.result.zipId}/download`)
  assert.equal(zipResponse.status, 200)
  assert.equal(zipResponse.headers.get('content-type'), 'application/zip')
  assert.match(zipResponse.headers.get('content-disposition') ?? '', /tea-leaves-v1\.zip/)
  const bytes = new Uint8Array(await zipResponse.arrayBuffer())
  assert.equal(bytes[0], 0x50)
  assert.equal(bytes[1], 0x4b)
  assert.equal(existsSync(dest), true)
})

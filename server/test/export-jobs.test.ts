import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import type { ImageSource } from '@scope/shared/annotationSchema'
import { exportJobs, removingStaging } from '../src/ExportJobs.ts'
import { ImageRequestError, projectImages } from '../src/ProjectImages.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { pythonCandidates } from '../src/process.ts'
import { projectImageRoutes } from '../src/routes/project-images.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file

test('keeps only the last finished jobs, and stops what runs when closed', async () => {
  const jobs = exportJobs(2)
  const ids: string[] = []
  for (let i = 0; i < 4; i++) {
    ids.push(jobs.start('p', 'dataset', async () => i).id)
    await sleep(1)
  }
  jobs.start('p', 'preprocess', (_progress, signal) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('stopped')))
  }))
  assert.deepEqual(jobs.list('p').map((job) => job.state), ['running', 'completed', 'completed'])
  assert.throws(() => jobs.get(ids[0]), { status: 404 })
  assert.equal(jobs.busy('p'), true)
  await jobs.close()
  assert.equal(jobs.list('p')[0].state, 'cancelled')
  assert.equal(jobs.busy('p'), false)
  assert.throws(() => jobs.start('p', 'dataset', async () => 1), { status: 503 })
})

test('removes only the staging folders a broken-off run left', async () => {
  const base = await mkdtemp(path.join(tmpdir(), 'scope-staging-'))
  try {
    const make = (name: string) => mkdir(path.join(base, name))
    await make('.scope-export-earlier')
    await make('leaves-v1')
    const broken = (error: Error) => removingStaging(base, '.scope-export-', undefined, async () => {
      await make('.scope-export-mine')
      throw error
    })
    // A failure the program reported is one it cleaned up after itself.
    await assert.rejects(broken(new ImageRequestError(422, 'no')))
    assert.ok(existsSync(path.join(base, '.scope-export-mine')))
    await rm(path.join(base, '.scope-export-mine'), { recursive: true })
    await assert.rejects(broken(new ImageRequestError(503, 'died')))
    assert.deepEqual((await readdir(base)).sort(), ['.scope-export-earlier', 'leaves-v1'])
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

test('exports in the background, and a cancelled export leaves nothing behind', {
  skip: !existsSync(python) && 'Requires the workspace Python environment with Pillow', timeout: 120_000,
}, async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-jobs-')))
  const photos = path.join(base, 'photos')
  const out = path.join(base, 'out')
  await mkdir(photos)
  await mkdir(out)
  execFileSync(python, ['-c', `
from PIL import Image
import sys
for i in range(40):
    Image.new("RGB", (900, 900), (i * 6, 0, 0)).save(f"{sys.argv[1]}/{i}.png")
`, photos])
  const database = path.join(base, 'projects.sqlite')
  const db = new ProjectRepository(database)
  const read = projectImages(root)
  const project = db.create({ name: 'Leaves', modelIds: [], directories: [
    { id: 'in', path: photos, access: 'read' }, { id: 'out', path: out, access: 'write' },
  ] })
  const classes = [{ id: 'leaf', name: 'leaf', color: '#3987e5' }]
  for (let i = 0; i < 40; i++) {
    const name = `${i}.png`
    const source = await read('inspect', photos, name) as ImageSource
    db.saveAnnotations({ projectId: project.id, directoryId: 'in', directoryPath: photos, name }, source, {
      revision: i, fingerprint: source.fingerprint, classes,
      boxes: [{ id: 'b', classId: 'leaf', x: 0.1, y: 0.2, width: 0.4, height: 0.3 }],
    })
  }
  // The pickers are stand-ins: no dialog is opened.
  const routes = projectImageRoutes(root, database, async (operation, ...rest) =>
    operation === 'choose' ? photos : operation === 'destination' ? out : read(operation, ...rest))
  const server = createServer((req, res) => routes.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  // Each request has its own connection, closed once it is answered.
  const send = (url: string, body?: unknown, method = body === undefined ? 'GET' : 'POST') =>
    new Promise<any>((done, fail) => {
      const text = body === undefined ? '' : JSON.stringify(body)
      request({ port, host: '127.0.0.1', path: `/api/${url}`, method, agent: false, headers: {
        origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'content-length': Buffer.byteLength(text),
      } }, (res) => {
        let reply = ''
        res.on('data', (chunk) => { reply += chunk })
        res.on('end', () => done(JSON.parse(reply)))
      }).on('error', fail).end(text)
    })
  const until = async (id: string, done: (job: any) => boolean) => {
    for (;;) {
      const job = await send(`exports/jobs/${id}`)
      if (done(job) || job.finishedAt) return job
      await sleep(10)
    }
  }
  try {
    const { grant } = await send(`project-images/choose?${new URLSearchParams({ path: photos })}`, {})
    const destination = { grant: (await send('project-images/choose-destination', {})).grant }
    const input = {
      project: project.id, sources: [{ directory: 'in', grant }], destination,
      split: { train: 80, val: 20, test: 0 }, seed: 1, keepFrames: false, skipProblems: false, recipe: null,
    }
    const first = await send('exports/jobs', input)
    assert.equal(first.state, 'running', first.error)
    const done = await until(first.id, () => false)
    assert.deepEqual([done.state, done.result.name, done.result.format, done.result.listed], ['completed', 'leaves-v1', 'yolo-detect', true])
    assert.deepEqual(db.exports(project.id).map((entry) => [entry.name, entry.format]), [['leaves-v1', 'yolo-detect']])
    const files = () => readdir(out, { recursive: true }).then((list) => list.sort())
    const before = await files()

    // Slow to write, so it is still writing when cancelled.
    const slow = { op: 'bilateral_filter', enabled: true, params: { diameter: 15, sigma_color: 75, sigma_space: 75 } }
    const recipe = db.createRecipe(project.id, { name: 'Slow', steps: [slow] })
    const second = await send('exports/jobs', { ...input, recipe: { id: recipe.id, revision: recipe.revision } })
    const writing = await until(second.id, (job) => job.phase === 'write')
    assert.equal(writing.phase, 'write')
    assert.ok((await readdir(out)).some((name) => name.startsWith('.scope-export-')))
    await send(`exports/jobs/${second.id}/cancel`, {})
    const cancelled = await until(second.id, () => false)
    assert.equal(cancelled.state, 'cancelled')
    assert.deepEqual(await files(), before)
    assert.equal(db.exports(project.id).length, 1)

    // A folder run is stopped the same way, and by the server closing.
    const run = await send('exports/folder-runs', {
      project: project.id, source: input.sources[0], destination,
      steps: [{ id: 's', ...slow }],
    })
    await until(run.id, (job) => job.done > 0)
    assert.ok((await readdir(out)).some((name) => name.startsWith('.scope-batch-')))
    await routes.close()
    assert.deepEqual(await files(), before)
  } finally {
    server.close()
    await routes.close()
    db.close()
    await rm(base, { recursive: true, force: true })
  }
})

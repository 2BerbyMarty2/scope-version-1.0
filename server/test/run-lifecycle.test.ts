import assert from 'node:assert/strict'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { trainingRuns, type SpawnWorker } from '../src/TrainingRuns.ts'

const base = await mkdtemp(path.join(tmpdir(), 'scope-lifecycle-'))
const children: ChildProcess[] = []
const repositories: ProjectRepository[] = []
after(async () => {
  for (const child of children) child.kill('SIGKILL')
  for (const db of repositories) db.close()
  await rm(base, { recursive: true, force: true })
})

const sleeper = () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
  children.push(child)
  return child.pid!
}
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid

let count = 0
async function setup() {
  const root = path.join(base, String(++count))
  await mkdir(path.join(root, 'models', 'leaf'), { recursive: true })
  writeFileSync(path.join(root, 'models', 'leaf', 'model.json'), '{"type":"detection"}')
  writeFileSync(path.join(root, 'models', 'leaf', 'w.pt'), 'abc')
  const db = new ProjectRepository(path.join(root, 'db.sqlite'))
  repositories.push(db)
  const project = db.create({ name: 'Leaves', modelIds: [], directories: [] }).id
  const dataset = path.join(root, 'out')
  await mkdir(dataset, { recursive: true })
  writeFileSync(path.join(dataset, 'manifest.json'), '{}')
  db.recordExport(project, {
    name: 'leaves-v1', path: dataset, classes: ['leaf'], leftOut: 0, cutBoxes: 0, droppedBoxes: 0,
    counts: { train: { images: 3, boxes: [3] }, val: { images: 1, boxes: [1] } },
    split: { train: 80, val: 20, test: 0 }, seed: 1, recipe: null,
  })
  const calls: string[][] = []
  const fail = { spawn: false }
  const fake: SpawnWorker = (_python, args) => {
    calls.push(args)
    return fail.spawn ? undefined : sleeper()
  }
  const runsDir = path.join(root, 'runs')
  const trashed: string[] = []
  const runs = trainingRuns(root, runsDir, () => db, fake, async (dir, id) => {
    trashed.push(id)
    rmSync(path.join(dir, id), { recursive: true })
  })
  const request = { exportId: db.exports(project)[0].id, modelId: 'leaf', epochs: 4, imageSize: 640, batch: 4, device: 'auto', seed: 7 }

  // A run that was cancelled after `epoch` epochs, as the worker leaves it.
  async function stopped(epoch = 2, state = 'cancelled') {
    const run = await runs.start(project, request)
    const folder = path.join(runsDir, run.id)
    writeFileSync(path.join(folder, 'pid'), String(deadPid()))
    writeFileSync(path.join(folder, 'manifest.json'), '{}')
    await mkdir(path.join(folder, 'train', 'weights'), { recursive: true })
    writeFileSync(path.join(folder, 'train', 'weights', 'last.pt'), 'checkpoint')
    writeFileSync(path.join(folder, 'cancel'), '')
    writeFileSync(path.join(folder, 'status.json'), JSON.stringify({
      state, startedAt: '2026-01-01T00:00:00.000Z', finishedAt: '2026-01-01T00:01:00.000Z',
      updatedAt: '2026-01-01T00:01:00.000Z', epoch, device: 'cpu', metrics: [], error: null, versions: {}, best: null,
    }))
    return { id: run.id, folder }
  }
  return { root, runsDir, db, project, runs, request, calls, fail, dataset, trashed, stopped }
}

test('a stopped run goes on from its checkpoint', async () => {
  const { project, runs, request, calls, stopped } = await setup()
  const { id, folder } = await stopped()
  assert.deepEqual([runs.list(project)[0].resumable, runs.list(project)[0].epoch], [true, 2])
  const run = runs.resume(project, id)
  assert.deepEqual([run.state, run.epoch, run.resumedFromEpoch, run.resumable, run.diskBytes], ['running', 2, 2, false, null])
  assert.deepEqual(calls.at(-1)!.slice(-4), ['-m', 'vision.train_worker', '--resume', folder])
  assert.equal(existsSync(path.join(folder, 'cancel')), false)
  // The minute already spent counts, the time it lay stopped does not.
  assert.ok(Math.abs(Date.now() - Date.parse(run.startedAt!) - 60_000) < 5_000)
  assert.throws(() => runs.resume(project, id), { status: 409 })
  await assert.rejects(runs.start(project, request), { status: 409 })
})

test('runs that cannot be resumed are refused and left as they were', async () => {
  const { db, project, runs, fail, dataset, stopped } = await setup()
  const done = await stopped(4)
  assert.throws(() => runs.resume(project, done.id), { status: 409 })
  const completed = await stopped(2, 'completed')
  assert.throws(() => runs.resume(project, completed.id), { status: 409 })
  const bare = await stopped()
  rmSync(path.join(bare.folder, 'train', 'weights', 'last.pt'))
  assert.throws(() => runs.resume(project, bare.id), { status: 409 })

  const run = await stopped()
  const before = readFileSync(path.join(run.folder, 'status.json'), 'utf8')
  fail.spawn = true
  assert.throws(() => runs.resume(project, run.id), { status: 503 })
  assert.equal(readFileSync(path.join(run.folder, 'status.json'), 'utf8'), before)
  fail.spawn = false
  writeFileSync(path.join(dataset, 'manifest.json'), '{"changed":true}')
  assert.throws(() => runs.resume(project, run.id), { status: 409, message: /changed/ })
  rmSync(dataset, { recursive: true })
  assert.throws(() => runs.resume(project, run.id), { status: 409, message: /no longer/ })
  assert.throws(() => runs.resume('other-project', run.id), { status: 404 })
  assert.equal(db.runs(project).length, 4)
})

test('deleting a run moves its folder and forgets it', async () => {
  const { db, project, runs, request, trashed, stopped, runsDir } = await setup()
  const old = await stopped()
  assert.ok(runs.list(project)[0].diskBytes! > 0)
  const active = await runs.start(project, request)
  await assert.rejects(runs.remove(project, active.id), { status: 409 })
  await assert.rejects(runs.remove(project, '../' + old.id), { status: 404 })
  await assert.rejects(runs.remove('other-project', old.id), { status: 404 })
  await runs.remove(project, old.id)
  assert.deepEqual(trashed, [old.id])
  assert.equal(existsSync(old.folder), false)
  assert.deepEqual(db.runs(project).map((run) => run.id), [active.id])
  assert.ok(existsSync(path.join(runsDir, active.id)))
})

test('clearing a deleted project skips links and paths outside the runs folder', async () => {
  const { root, runsDir, db, project, runs, trashed, stopped } = await setup()
  const { id } = await stopped()
  symlinkSync(path.join(root, 'models'), path.join(runsDir, 'link'))
  const ids = db.runs(project).map((run) => run.id)
  db.remove(project)
  await runs.discardFolders([...ids, '../models', 'missing'])
  assert.deepEqual(trashed, [id])
  assert.ok(existsSync(path.join(root, 'models', 'leaf', 'w.pt')))
})

import assert from 'node:assert/strict'
import { execFileSync, spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { chmod, mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { trainingRuns, type SpawnWorker } from '../src/TrainingRuns.ts'

const base = await mkdtemp(path.join(tmpdir(), 'scope-training-'))
const children: ChildProcess[] = []
const repositories: ProjectRepository[] = []
after(async () => {
  for (const child of children) child.kill('SIGKILL')
  for (const db of repositories) db.close()
  await rm(base, { recursive: true, force: true })
})

// A worker stand-in that stays alive.
const sleeper = () => {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
  children.push(child)
  return child.pid!
}
const deadPid = () => spawnSync(process.execPath, ['-e', '']).pid

let count = 0
async function setup(spawnWorker?: SpawnWorker | 'real') {
  const root = path.join(base, String(++count))
  for (const [id, type, weights] of [['leaf', 'detection', true], ['sorter', 'classification', true], ['empty', 'detection', false]] as const) {
    await mkdir(path.join(root, 'models', id), { recursive: true })
    writeFileSync(path.join(root, 'models', id, 'model.json'), JSON.stringify({ type }))
    if (weights) writeFileSync(path.join(root, 'models', id, 'w.pt'), 'abc')
  }
  const db = new ProjectRepository(path.join(root, 'db.sqlite'))
  repositories.push(db)
  const project = db.create({ name: 'Leaves', modelIds: [], directories: [] }).id
  const exported = async (name: string, val: number, present = true) => {
    const folder = path.join(root, 'out', name)
    await mkdir(folder, { recursive: true })
    if (present) writeFileSync(path.join(folder, 'manifest.json'), '{}')
    db.recordExport(project, {
      name, path: folder, classes: ['leaf'], leftOut: 0, cutBoxes: 0, droppedBoxes: 0,
      counts: { train: { images: 3, boxes: [3] }, ...(val ? { val: { images: val, boxes: [1] } } : {}) },
      split: { train: 80, val: 20, test: 0 }, seed: 1, recipe: null,
    })
    return db.exports(project).find((entry) => entry.name === name)!.id
  }
  const calls: { python: string; args: string[]; cwd: string; logFile: string }[] = []
  const fake: SpawnWorker = (python, args, cwd, logFile) => {
    calls.push({ python, args, cwd, logFile })
    return sleeper()
  }
  const runsDir = path.join(root, 'runs')
  const runs = trainingRuns(root, runsDir, () => db, spawnWorker === 'real' ? undefined : spawnWorker ?? fake)
  const request = {
    exportId: await exported('leaves-v1', 1), modelId: 'leaf', epochs: 2, imageSize: 640, batch: 4, device: 'auto', seed: 7,
  }
  return { root, runsDir, db, project, runs, request, calls, exported }
}

const status = (folder: string, fields: object = {}) => writeFileSync(path.join(folder, 'status.json'), JSON.stringify({
  state: 'running', startedAt: new Date().toISOString(), finishedAt: null, updatedAt: new Date().toISOString(),
  epoch: 1, device: 'cpu', metrics: [], error: null, versions: {}, best: null, ...fields,
}))
const age = (file: string, ms: number) => utimesSync(file, new Date(Date.now() - ms), new Date(Date.now() - ms))
const folders = (dir: string) => existsSync(dir) ? readdirSync(dir) : []

async function until(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await sleep(25)
  assert.ok(check())
}

test('a run is set up, spawned and recorded', async () => {
  const { root, runsDir, db, project, runs, request, calls } = await setup()
  const run = await runs.start(project, request)
  const folder = path.join(runsDir, run.id)
  assert.equal(run.state, 'queued')
  assert.deepEqual([run.requestedDevice, run.device, db.runs(project)[0].device], ['auto', null, 'auto'])
  assert.equal(run.datasetName, 'leaves-v1')
  assert.equal(run.modelRevision, 'ba7816bf8f01')
  assert.deepEqual(db.runs(project).map((entry) => entry.id), [run.id])
  assert.equal(readFileSync(path.join(folder, 'base.pt'), 'utf8'), 'abc')
  assert.deepEqual(JSON.parse(readFileSync(path.join(folder, 'config.json'), 'utf8')), {
    dataset: path.join(root, 'out', 'leaves-v1'), weights: path.join(folder, 'base.pt'),
    epochs: 2, imageSize: 640, batch: 4, device: 'auto', seed: 7,
  })
  assert.ok(Number(readFileSync(path.join(folder, 'pid'), 'utf8')) > 1)
  assert.deepEqual(calls[0].args.slice(-3), ['-m', 'vision.train_worker', folder])
  assert.equal(calls[0].cwd, root)
  assert.equal(calls[0].logFile, path.join(folder, 'log.txt'))
  assert.equal(runs.list(project)[0].id, run.id)
  await assert.rejects(runs.start(project, request), { status: 409 })
})

test('refused requests and failures leave no run behind', async () => {
  const { runsDir, db, project, runs, request, exported } = await setup()
  for (const [changes, code] of [
    [{ epochs: 0 }, 400], [{ modelId: '../leaf' }, 400], [{ path: '/x' }, 400], [{ exportId: 'nope' }, 404],
    [{ exportId: await exported('no-val', 0) }, 422], [{ exportId: await exported('gone', 1, false) }, 409],
    [{ modelId: 'sorter' }, 422], [{ modelId: 'empty' }, 409], [{ modelId: 'absent' }, 404],
  ] as const) await assert.rejects(runs.start(project, { ...request, ...changes }), { status: code }, JSON.stringify(changes))
  await assert.rejects(runs.start('other-project', request), { status: 404 })
  assert.deepEqual(folders(runsDir), [])

  for (const spawnWorker of [() => undefined, () => { throw new Error('EACCES') }] as SpawnWorker[]) {
    const other = await setup(spawnWorker)
    await assert.rejects(other.runs.start(other.project, other.request), { status: 503 })
    assert.deepEqual(folders(other.runsDir), [])
    assert.deepEqual(other.db.runs(other.project), [])
  }
  const unrecorded = await setup()
  unrecorded.db.recordRun = () => { throw new Error('disk full') }
  await assert.rejects(unrecorded.runs.start(unrecorded.project, unrecorded.request), { status: 500 })
  assert.deepEqual(folders(unrecorded.runsDir), [])
  assert.deepEqual(db.runs(project), [])
})

test('two starts at once make one run, and another project has to wait', async () => {
  const { runsDir, db, project, runs, request } = await setup()
  const results = await Promise.allSettled([runs.start(project, request), runs.start(project, request)])
  assert.deepEqual(results.map((result) => result.status).sort(), ['fulfilled', 'rejected'])
  assert.equal(folders(runsDir).length, 1)
  // Another project, or this one going away, doesn't free the computer.
  const other = db.create({ name: 'Stems', modelIds: [], directories: [] }).id
  const { id, present, createdAt, ...fields } = db.exports(project)[0]
  db.remove(project)
  db.recordExport(other, fields)
  await assert.rejects(runs.start(other, { ...request, exportId: db.exports(other)[0].id }), { status: 409, message: /still going/ })
})

test('the state follows the process, status.json and the cancel file', async () => {
  const { runsDir, project, runs, request } = await setup()
  const { id } = await runs.start(project, request)
  const folder = path.join(runsDir, id)
  const file = (name: string) => path.join(folder, name)
  const pid = readFileSync(file('pid'), 'utf8')
  const state = () => runs.list(project)[0]

  age(file('pid'), 6 * 60_000)
  assert.equal(state().state, 'interrupted')
  writeFileSync(file('pid'), pid)
  writeFileSync(file('status.json'), '{ half')
  assert.equal(state().state, 'queued')

  status(folder)
  assert.deepEqual([state().state, state().epoch, state().device, state().requestedDevice], ['running', 1, 'cpu', 'auto'])
  status(folder, { updatedAt: new Date(Date.now() - 11 * 60_000).toISOString() })
  assert.equal(state().state, 'interrupted')

  writeFileSync(file('pid'), String(deadPid()))
  status(folder)
  assert.equal(state().state, 'interrupted')
  assert.throws(() => runs.cancel(project, id), { status: 409 })
  for (const terminal of ['completed', 'failed', 'cancelled']) {
    status(folder, { state: terminal, error: terminal === 'failed' ? 'boom' : null, best: 'weights/best.pt' })
    assert.equal(state().state, terminal)
    assert.equal(state().best, 'weights/best.pt')
  }

  rmSync(file('status.json'))
  assert.equal(state().state, 'interrupted')
  writeFileSync(file('log.txt'), '\x1b[31mred\x1b[0m\r\n 1/2  10%\r\x1b[K 1/2 100%\r\nModuleNotFoundError: No module named x\n')
  assert.equal(state().state, 'failed')
  assert.match(state().error!, /No module named x/)
  assert.equal(runs.get(project, id).log, 'red\n 1/2 100%\nModuleNotFoundError: No module named x\n')
  writeFileSync(file('log.txt'), 'x'.repeat(100_000))
  assert.equal(runs.get(project, id).log.length, 16 * 1024)

  assert.throws(() => runs.get(project, '../' + id), { status: 404 })
  assert.throws(() => runs.get('other-project', id), { status: 404 })
  assert.throws(() => runs.cancel('other-project', id), { status: 404 })
})

test('cancel asks first and kills after ten seconds', async () => {
  const { runsDir, project, runs, request } = await setup()
  const { id } = await runs.start(project, request)
  const folder = path.join(runsDir, id)
  status(folder)
  assert.equal(runs.cancel(project, id).state, 'cancelling')
  assert.ok(existsSync(path.join(folder, 'cancel')))
  // Too soon to kill.
  assert.equal(runs.cancel(project, id).state, 'cancelling')
  await sleep(100)
  assert.equal(runs.list(project)[0].state, 'cancelling')
  await assert.rejects(runs.start(project, request), { status: 409 })

  age(path.join(folder, 'cancel'), 11_000)
  runs.cancel(project, id)
  await until(() => runs.list(project)[0].state === 'cancelled')
  await runs.start(project, request)
})

test('the default spawn detaches, logs and reaps the worker', { skip: process.platform === 'win32' }, async () => {
  const { root, runsDir, project, runs, request } = await setup('real')
  const python = path.join(root, '.venv', 'bin', 'python')
  await mkdir(path.dirname(python), { recursive: true })

  // Not executable: spawning fails, which must not crash anything.
  writeFileSync(python, '#!/bin/sh\necho "$@"\necho oops >&2\nexec sleep 1\n')
  await assert.rejects(runs.start(project, request), { status: 503 })
  assert.deepEqual(folders(runsDir), [])

  await chmod(python, 0o755)
  const { id } = await runs.start(project, request)
  const pid = Number(readFileSync(path.join(runsDir, id, 'pid'), 'utf8'))
  assert.equal(Number(execFileSync('ps', ['-o', 'pgid=', '-p', String(pid)])), pid, 'its own process group')
  await until(() => runs.list(project)[0].state === 'failed')
  const { log } = runs.get(project, id)
  assert.match(log, /-m vision\.train_worker/)
  assert.match(log, /oops/)
})

test('a record from before runs said who started them was started in the app', async () => {
  const { runsDir, db, project, runs, request } = await setup()
  assert.equal((await runs.start(project, request)).startedBy, 'app')
  db.recordRun(project, { ...request, device: 'auto', id: 'older', createdAt: new Date().toISOString(), datasetName: 'leaves-v1', modelRevision: 'abc' })
  await mkdir(path.join(runsDir, 'older'), { recursive: true })
  assert.equal(runs.list(project).find((run) => run.id === 'older')!.startedBy, 'app')
})

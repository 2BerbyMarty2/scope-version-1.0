import assert from 'node:assert/strict'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { bestEpoch, canPublish, comparable, differs } from '../../client/src/components/history/compare.ts'
import { predictionRequest } from '../../client/src/data/predictionSchema.ts'
import { modelInfoSchema } from '../../client/src/types.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { trainingRuns } from '../src/TrainingRuns.ts'

const base = await mkdtemp(path.join(tmpdir(), 'scope-history-'))
const children: ChildProcess[] = []
const repositories: ProjectRepository[] = []
after(async () => {
  for (const child of children) child.kill('SIGKILL')
  for (const db of repositories) db.close()
  await rm(base, { recursive: true, force: true })
})

const epoch = (number: number, map5095: number | null) => ({
  epoch: number, boxLoss: 1, clsLoss: 1, dflLoss: 1, precision: 0.5, recall: 0.4, map50: 0.7, map5095,
})

let count = 0
// One run that has finished, in a temporary project root with a catalog model as its base.
async function setup(state = 'completed', metrics = [epoch(1, 0.2), epoch(2, 0.4567), epoch(3, 0.3)]) {
  const root = path.join(base, String(++count))
  await mkdir(path.join(root, 'models', 'yolo11n'), { recursive: true })
  writeFileSync(path.join(root, 'models', 'yolo11n', 'yolo11n.pt'), 'base')
  await mkdir(path.join(root, 'model-info'))
  for (const id of ['yolo11n', 'resnet50']) {
    writeFileSync(path.join(root, 'model-info', `${id}.json`), readFileSync(new URL(`../../model-info/${id}.json`, import.meta.url)))
  }
  const db = new ProjectRepository(path.join(root, 'db.sqlite'))
  repositories.push(db)
  const project = db.create({ name: 'Leaves', modelIds: ['yolo11n'], directories: [] }).id
  const dataset = path.join(root, 'out', 'leaves-v1')
  await mkdir(dataset, { recursive: true })
  writeFileSync(path.join(dataset, 'manifest.json'), '{}')
  const split = { images: 3, boxes: [3] }
  db.recordExport(project, {
    name: 'leaves-v1', path: dataset, classes: ['leaf'], leftOut: 0, cutBoxes: 0, droppedBoxes: 0,
    counts: { train: split, val: split }, split: { train: 80, val: 20, test: 0 }, seed: 1, recipe: null,
  })
  const runsDir = path.join(root, 'runs')
  const runs = trainingRuns(root, runsDir, () => db, () => {
    const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' })
    children.push(child)
    return child.pid
  })
  const { id } = await runs.start(project, {
    exportId: db.exports(project)[0].id, modelId: 'yolo11n', epochs: 3, imageSize: 320, batch: 4, device: 'cpu', seed: 0,
  })
  const folder = path.join(runsDir, id)
  await mkdir(path.join(folder, 'train', 'weights'), { recursive: true })
  const best = path.join(folder, 'train', 'weights', 'best.pt')
  writeFileSync(best, 'trained')
  writeFileSync(path.join(folder, 'manifest.json'), JSON.stringify({
    classes: [{ id: 'a', name: 'leaf' }, { id: 'b', name: 'stem' }],
    images: [{ split: 'train' }, { split: 'train' }, { split: 'val' }],
  }))
  const status = (fields: object = {}) => writeFileSync(path.join(folder, 'status.json'), JSON.stringify({
    state, startedAt: '2026-05-01T10:00:00.000Z', finishedAt: '2026-05-01T10:05:00.000Z', updatedAt: new Date().toISOString(),
    epoch: metrics.length, device: 'cpu', metrics, error: null, versions: {}, best: 'train/weights/best.pt', ...fields,
  }))
  status()
  const models = () => readdirSync(path.join(root, 'models')).sort()
  const assigned = () => db.list().find((entry) => entry.id === project)!.modelIds
  return { root, db, project, runs, id, folder, best, status, models, assigned }
}

test('a completed run becomes a valid trained model, once', async () => {
  const { root, project, runs, id, best, models, assigned } = await setup()
  assert.equal(runs.list(project)[0].publishedAs, null)
  const run = runs.publish(project, id, { name: '  Léaf finder, v2!  ' })
  assert.equal(run.publishedAs, 'leaf-finder-v2')
  assert.ok(predictionRequest.safeParse({ modelId: run.publishedAs }).success)
  assert.equal(runs.list(project)[0].publishedAs, 'leaf-finder-v2')
  assert.equal(runs.get(project, id).publishedAs, 'leaf-finder-v2')
  assert.deepEqual(models(), ['leaf-finder-v2', 'yolo11n'])
  assert.deepEqual(assigned(), ['yolo11n', 'leaf-finder-v2'])
  const folder = path.join(root, 'models', 'leaf-finder-v2')
  assert.equal(readFileSync(path.join(folder, 'leaf-finder-v2.pt'), 'utf8'), 'trained')
  assert.ok(existsSync(best), 'the run keeps its weights')

  const json = JSON.parse(readFileSync(path.join(folder, 'model.json'), 'utf8'))
  const info = modelInfoSchema.parse(json)
  assert.equal(json.runId, id)
  assert.equal(info.name, 'Léaf finder, v2!')
  assert.deepEqual([info.id, info.kind, info.basedOn, info.type, info.support], ['leaf-finder-v2', 'trained', 'yolo11n', 'detection', undefined])
  assert.deepEqual([info.family, info.details.parameters, info.details.license], ['YOLO11', '2.6M', 'AGPL-3.0'])
  assert.deepEqual([info.details.classes, info.details.inputSize], ['leaf, stem', '320 × 320'])
  assert.deepEqual(info.details.metric, { label: 'mAP50-95 (your validation set)', value: '45.7' })
  assert.deepEqual([info.origin!.year, info.origin!.trainedAt], [2026, '2026-05-01'])
  assert.match(info.origin!.trainedOn, /leaves-v1 \(2 training and 1 validation images\)/)
  assert.ok(!JSON.stringify(json).includes(root), 'no full paths')

  assert.throws(() => runs.publish(project, id, { name: 'again' }), { status: 409, message: /already/ })
})

test('no metric is written when no epoch reported one', async () => {
  const { root, project, runs, id } = await setup('completed', [epoch(1, null)])
  runs.publish(project, id, { name: 'plain' })
  const info = modelInfoSchema.parse(JSON.parse(readFileSync(path.join(root, 'models', 'plain', 'model.json'), 'utf8')))
  assert.equal(info.details.metric, undefined)
})

test('runs that did not complete, or lack weights, never publish', async () => {
  for (const state of ['failed', 'cancelled', 'running']) {
    const { project, runs, id, models, assigned } = await setup(state)
    assert.throws(() => runs.publish(project, id, { name: 'x' }), { status: 409 }, state)
    assert.deepEqual(models(), ['yolo11n'])
    assert.deepEqual(assigned(), ['yolo11n'])
  }
  const { root, project, runs, id, folder, best, status, models } = await setup()
  // A dead worker that never finished reads as interrupted.
  status({ state: 'running' })
  writeFileSync(path.join(folder, 'pid'), '999999999')
  assert.throws(() => runs.publish(project, id, { name: 'x' }), { status: 409 })

  const outside = path.join(root, 'outside.pt')
  writeFileSync(outside, 'other')
  for (const value of [null, outside, '../../outside.pt', 'train/weights/none.pt', '.']) {
    status({ best: value })
    assert.throws(() => runs.publish(project, id, { name: 'x' }), { status: 409 }, String(value))
  }
  status()
  rmSync(best)
  symlinkSync(outside, best)
  assert.throws(() => runs.publish(project, id, { name: 'x' }), { status: 409 })
  assert.deepEqual(models(), ['yolo11n'])
})

test('bad requests and clashing names are refused and leave nothing', async () => {
  const { db, project, runs, id, folder, models, assigned } = await setup()
  for (const body of [{}, { name: ' ' }, { name: '!!!' }, { name: 'x'.repeat(61) }, { name: 'x', path: '/' }, null]) {
    assert.throws(() => runs.publish(project, id, body), { status: 400 }, JSON.stringify(body))
  }
  for (const name of ['YOLO11N', 'ResNet50']) {
    assert.throws(() => runs.publish(project, id, { name }), { status: 409, message: /already exists/ }, name)
  }
  assert.throws(() => runs.publish('other', id, { name: 'x' }), { status: 404 })
  assert.throws(() => runs.publish(project, '../' + id, { name: 'x' }), { status: 404 })

  // Assigning fails after the folder is in place: it is taken away again.
  const update = db.update.bind(db)
  db.update = () => { throw new Error('disk full') }
  assert.throws(() => runs.publish(project, id, { name: 'x' }), { status: 500 })
  db.update = update
  assert.deepEqual(models(), ['yolo11n'])
  assert.deepEqual(assigned(), ['yolo11n'])

  rmSync(path.join(folder, 'manifest.json'))
  assert.throws(() => runs.publish(project, id, { name: 'x' }), { status: 409 })
  assert.deepEqual(models(), ['yolo11n'])
})

test('comparison and eligibility helpers', () => {
  assert.equal(bestEpoch([epoch(1, null), epoch(2, 0), epoch(3, 0)])!.epoch, 3)
  assert.equal(bestEpoch([epoch(1, null)]), undefined)
  assert.equal(comparable([], { exportId: 'a' }), true)
  assert.equal(comparable([{ exportId: 'a' }], { exportId: 'b' }), false)
  assert.equal(canPublish({ state: 'completed', best: 'b', publishedAs: null }), true)
  assert.equal(canPublish({ state: 'cancelled', best: 'b', publishedAs: null }), false)
  assert.equal(canPublish({ state: 'completed', best: 'b', publishedAs: 'm' }), false)
  assert.deepEqual([differs(['1', '1']), differs(['1', '2'])], [false, true])
})

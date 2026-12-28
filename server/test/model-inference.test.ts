import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { modelInference } from '../src/ModelInference.ts'
import type { Runner } from '../src/process.ts'

let base: string
let root: string

async function model(id: string, files: string[], type?: string) {
  const folder = path.join(root, 'models', id)
  await mkdir(folder, { recursive: true })
  for (const file of files) await writeFile(path.join(folder, file), 'not really weights')
  if (type) await writeFile(path.join(folder, 'model.json'), JSON.stringify({ id, type }))
}

const catalog = (id: string, type: string) => writeFile(path.join(root, 'model-info', `${id}.json`), JSON.stringify({ id, type }))

before(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-inference-')))
  root = path.join(base, 'project')
  await mkdir(path.join(root, 'model-info'), { recursive: true })
  await model('leaf', ['b.pt', 'a.pt', '._a.pt'], 'detection')
  await model('from-catalog', ['w.pt'])
  await catalog('from-catalog', 'detection')
  await model('broken-json', ['w.pt'])
  await writeFile(path.join(root, 'models', 'broken-json', 'model.json'), '{')
  await catalog('broken-json', 'detection')
  await model('folder-wins', ['w.pt'], 'segmentation')
  await catalog('folder-wins', 'detection')
  await model('unknown-type', ['w.pt'])
  await model('empty', ['w.onnx'], 'detection')

  await mkdir(path.join(base, 'outside'))
  await writeFile(path.join(base, 'outside', 'evil.pt'), 'x')
  await model('file-link', [], 'detection')
  await symlink(path.join(base, 'outside', 'evil.pt'), path.join(root, 'models', 'file-link', 'w.pt'))
  await symlink(path.join(base, 'outside'), path.join(root, 'models', 'folder-link'))
  await catalog('folder-link', 'detection')
  await model('dead-link', [], 'detection')
  await symlink(path.join(base, 'nothing.pt'), path.join(root, 'models', 'dead-link', 'w.pt'))
  await model('inside-link', [], 'detection')
  await symlink(path.join(root, 'models', 'leaf', 'a.pt'), path.join(root, 'models', 'inside-link', 'w.pt'))
})

after(() => rm(base, { recursive: true, force: true }))

const noPython: Runner = async () => assert.fail('Python must not run')

const good = {
  modelId: 'leaf', revision: '0123456789ab', device: 'cpu', ms: 12.5, width: 640, height: 480,
  classes: ['leaf', 'stem'], boxes: [{ classIndex: 1, confidence: 0.9, x: 0.1, y: 0.2, width: 0.3, height: 0.4 }],
}
const answers = (stdout: string): Runner => async () => ({ ok: true, stdout })
const ok = (value: unknown) => answers(JSON.stringify({ status: 'ok', value }))

const predict = (run: Runner, input: unknown = { modelId: 'leaf' }) => modelInference(root, run)('/images', 'a.png', 'f', input)

test('a request that is not just a model id is refused', async () => {
  for (const input of [
    null, 'leaf', {}, { modelId: 7 }, { modelId: '' }, { modelId: '..' }, { modelId: '../leaf' }, { modelId: 'leaf/x' },
    { modelId: 'a'.repeat(81) }, { modelId: 'leaf', weights: '/tmp/x.pt' },
  ]) await assert.rejects(predict(noPython, input), { status: 400 })
})

test('models without usable weights or of another type never reach Python', async () => {
  for (const [modelId, status] of [
    ['missing', 404], ['LEAF', 404], ['empty', 409], ['dead-link', 409], ['file-link', 403], ['folder-link', 403],
    ['folder-wins', 422], ['unknown-type', 422],
  ] as const) await assert.rejects(predict(noPython, { modelId }), { status }, modelId)
  await assert.rejects(predict(noPython, { modelId: 'empty' }), { message: /weights .* missing/ })
  await assert.rejects(modelInference(path.join(base, 'nowhere'), noPython)('/images', 'a.png', '', { modelId: 'leaf' }), { status: 404 })
})

test('Python gets the weights found on the server, with the limits and the signal', async () => {
  const signal = new AbortController().signal
  for (const [modelId, weights] of [
    ['leaf', 'leaf/a.pt'], ['inside-link', 'leaf/a.pt'], ['from-catalog', 'from-catalog/w.pt'], ['broken-json', 'broken-json/w.pt'],
  ]) {
    let calls = 0
    const run: Runner = async (_file, args, timeout, cwd, maxBuffer, input, given) => {
      calls++
      assert.deepEqual(args.slice(args.indexOf('-m')),
        ['-m', 'vision.project_predict', '/images', 'a.png', 'f', modelId, path.join(root, 'models', weights)])
      assert.deepEqual([timeout, cwd, maxBuffer, input, given], [120_000, root, 1024 * 1024, undefined, signal])
      return { ok: true, stdout: JSON.stringify({ status: 'ok', value: { ...good, modelId } }) }
    }
    assert.deepEqual(await modelInference(root, run)('/images', 'a.png', 'f', { modelId }, signal), { ...good, modelId })
    assert.equal(calls, 1)
  }
})

test('a reply that is not a prediction for this model is a 502', async () => {
  const box = good.boxes[0]
  for (const value of [
    undefined, {}, { ...good, modelId: 'other' }, { ...good, device: 'tpu' }, { ...good, boxes: [{ ...box, classIndex: 2 }] },
    { ...good, boxes: [{ ...box, x: 1.5 }] }, { ...good, boxes: Array(301).fill(box) },
  ]) await assert.rejects(predict(ok(value)), { status: 502 })
  await assert.rejects(predict(answers('not json')), { status: 502 })
})

test('failures from Python keep their status and message', async () => {
  for (const [status, code] of [['denied', 403], ['missing', 404], ['conflict', 409], ['error', 422]] as const) {
    await assert.rejects(predict(answers(JSON.stringify({ status, message: 'why' }))), { status: code, message: 'why' })
  }
  await assert.rejects(predict(async () => ({ ok: false, reason: 'timeout', message: '' })), { status: 503 })
})

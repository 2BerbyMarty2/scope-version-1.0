import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { FolderRunProgress } from '../../client/src/data/batchSchema.ts'
import { batchPreprocess } from '../src/BatchPreprocess.ts'
import { pythonCandidates, type Runner } from '../src/process.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file

const step = (op: string, params = {}, enabled = true) => ({ id: op, op, enabled, params })
const request = {
  project: 'p1', source: { directory: 'in', grant: 's' }, destination: { directory: 'out', grant: 'd' },
  steps: [step('invert', {}, false), step('flip_horizontal'), step('crop', { x1: 9, y1: 9, x2: 1, y2: 1 })],
}
const grants: Record<string, { root: string; path: string }> = { s: { root: '/real/in', path: '~/in' }, d: { root: '/real/out', path: '~/out' } }
const grant = (id: string) => grants[id]

test('checks the request before running it, and words a failing step', async () => {
  let sent: unknown
  let reply: object = { status: 'error', message: 'No image could be processed.', step: 1 }
  const run: Runner = async (_file, _args, _timeout, _cwd, _buffer, input, _signal, onErrorLine) => {
    sent = JSON.parse(input!)
    onErrorLine?.('a library warning')
    onErrorLine?.('{"done":1,"total":2}')
    return { ok: true, stdout: JSON.stringify(reply) }
  }
  const { prepare } = batchPreprocess(root, run)
  const checked: string[][] = []
  const allow = (...args: string[]) => { checked.push(args) }

  const refused: [object, number][] = [
    [{ steps: [] }, 400], [{ steps: [step('nope')] }, 400], [{ steps: [step('gamma', { value: 99 })] }, 400],
    [{ steps: [step('invert', {}, false)] }, 422], [{ source: { directory: 'in', grant: 'x' } }, 403],
    [{ destination: { directory: 'out', grant: 'x' } }, 403],
  ]
  for (const [change, status] of refused) assert.throws(() => prepare({ ...request, ...change }, grant, allow), { status })
  assert.throws(() => prepare(request, grant, () => { throw new Error('not assigned') }), /not assigned/)
  assert.equal(sent, undefined)

  const progress: FolderRunProgress[] = []
  await assert.rejects(prepare(request, grant, allow)((next) => progress.push(next)), {
    status: 422, message: 'No image could be processed. (step 3, Crop)',
  })
  assert.deepEqual(checked, [['p1', 'out', '~/out']])
  assert.deepEqual(progress, [{ done: 1, total: 2 }])
  assert.deepEqual(sent, {
    source: '/real/in', destination: '/real/out', name: 'p1',
    steps: [{ op: 'flip_horizontal' }, { op: 'crop', x1: 9, y1: 9, x2: 1, y2: 1 }],
  })

  reply = { status: 'ok', value: { name: 'x' } }
  await assert.rejects(prepare(request, grant, allow)(), { status: 502 })
})

test('preprocesses a folder into a new folder, and can be cancelled', {
  skip: !existsSync(python) && 'Requires the workspace Python environment with Pillow',
}, async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-batch-')))
  try {
    const photos = path.join(base, 'photos')
    const out = path.join(base, 'out')
    await mkdir(photos)
    await mkdir(out)
    execFileSync(python, ['-c', `
from PIL import Image
import sys
for i in range(30):
    Image.new("RGB", (900, 900), "red").save(f"{sys.argv[1]}/{i}.png")
`, photos])
    const folders: Record<string, { root: string; path: string }> = { s: { root: photos, path: photos }, d: { root: out, path: out } }
    const { prepare } = batchPreprocess(root)
    const start = (steps: object[]) => prepare({ ...request, steps }, (id) => folders[id], () => {})

    const progress: FolderRunProgress[] = []
    const result = await start([step('grayscale')])((next) => progress.push(next))
    assert.deepEqual(result, { name: 'photos-preprocessed-v1', path: path.join(out, 'photos-preprocessed-v1'), written: 30, failed: [] })
    assert.deepEqual(progress.at(-1), { done: 30, total: 30 })
    assert.equal((await readdir(result.path)).length, 31)

    const cancel = new AbortController()
    await assert.rejects(start([step('bilateral_filter', { diameter: 15, sigma_color: 75, sigma_space: 75 })])(() => cancel.abort(), cancel.signal))
    // The program is told to stop, and removes its unfinished folder as it does.
    for (let tries = 0; tries < 300 && (await readdir(out)).length > 1; tries++) await new Promise((done) => setTimeout(done, 100))
    assert.deepEqual(await readdir(out), ['photos-preprocessed-v1'])
    assert.equal((await readdir(photos)).length, 30)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { imagePreview } from '../src/ImagePreview.ts'
import { pythonCandidates, type Runner } from '../src/process.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file
const skip = !existsSync(python) && 'Requires the workspace Python environment with OpenCV'
const step = (op: string, params: object = {}, enabled = true) => ({ op, enabled, params })

test('steps the panel cannot produce never reach Python', async () => {
  const run: Runner = async () => assert.fail('Python must not run')
  const preview = imagePreview(root, run)
  for (const steps of [
    'grayscale', [null], [step('draw_boxes')], [step('__class__')], [{ op: 'invert', params: {} }],
    [step('resize', { width: 1e9, height: 10 })], [step('resize', { width: 64.5, height: 64 })], [step('resize', { width: 64 })],
    [step('gaussian_blur', { ksize: 4, sigma_x: 0 })], [step('sobel', { direction: 'z', ksize: 3 })],
    Array(51).fill(step('invert')),
  ]) await assert.rejects(preview('/x', 'a.png', '', { steps }), { status: 400 })
  for (const boxes of ['x', [null], [{ id: 'a', classId: 'c', x: 2, y: 0, width: 0.1, height: 0.1 }]]) {
    await assert.rejects(preview('/x', 'a.png', '', { steps: [step('invert')], boxes }), { status: 400 })
  }
})

test('previews show what the Python pipeline makes of the image', { skip }, async () => {
  const folder = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-preview-')))
  try {
    // A color chart: red, green and blue thirds. The JPEG is stored sideways with an orientation tag.
    execFileSync(python, ['-c', `
from PIL import Image
import sys
chart = Image.new("RGB", (300, 100))
for i, color in enumerate(((255, 0, 0), (0, 255, 0), (0, 0, 255))):
    chart.paste(color, (i * 100, 0, i * 100 + 100, 100))
chart.save(sys.argv[1] + "/chart.png")
exif = Image.Exif(); exif[274] = 6
chart.save(sys.argv[1] + "/sideways.jpg", exif=exif, quality=95)
Image.new("RGB", (2000, 1000), "red").save(sys.argv[1] + "/large.png")
`, folder])
    const before = await readFile(path.join(folder, 'chart.png'))
    const fingerprint = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex')
    const preview = imagePreview(root)
    async function show(name: string, steps: unknown, points: [number, number][]) {
      const result = await preview(folder, name, fingerprint(await readFile(path.join(folder, name))), { steps })
      const read = execFileSync(python, ['-c', `
import io, json, sys
from PIL import Image
image = Image.open(io.BytesIO(sys.stdin.buffer.read()))
print(json.dumps([image.size, [image.convert("RGB").getpixel(tuple(p)) for p in json.loads(sys.argv[1])]]))
`, JSON.stringify(points)], { input: Buffer.from(result.base64, 'base64') })
      const [size, colors] = JSON.parse(read.toString())
      return { width: result.width, height: result.height, size, colors }
    }
    const [red, green, blue] = [[255, 0, 0], [0, 255, 0], [0, 0, 255]]

    // Red and blue stay where they were, mirrored by the flip. A disabled step does nothing.
    assert.deepEqual(await show('chart.png', [step('invert', {}, false), step('flip_horizontal')], [[50, 50], [150, 50], [250, 50]]),
      { width: 300, height: 100, size: [300, 100], colors: [blue, green, red] })
    assert.deepEqual((await show('chart.png', [step('letterbox', { width: 300, height: 300, color: 114 })], [[50, 10], [50, 150]])).colors, [[114, 114, 114], red])
    assert.deepEqual((await show('chart.png', [step('grayscale')], [[50, 50], [250, 50]])).colors, [[76, 76, 76], [29, 29, 29]])

    // The orientation tag is applied, as the browser does.
    const upright = await show('sideways.jpg', [step('flip_vertical')], [[50, 50]])
    assert.deepEqual(upright.size, [100, 300])
    assert.ok(upright.colors[0][2] > 240 && upright.colors[0][0] < 15)

    // A big result keeps its real size in the answer, and only the picture shrinks.
    const large = await show('large.png', [step('flip_vertical')], [])
    assert.deepEqual([large.width, large.height, large.size], [2000, 1000, [1600, 800]])

    // Boxes move with the picture: the first is cut by the crop, the second is lost.
    const box = (id: string, x: number, y: number, width: number, height: number) => ({ id, classId: 'c', x, y, width, height })
    const moved = await preview(folder, 'chart.png', '', {
      steps: [step('flip_horizontal'), step('crop', { x1: 200, y1: 0, x2: 300, y2: 50 })],
      boxes: [box('a', 0.1, 0.2, 0.1, 0.6), box('b', 0.6, 0.2, 0.1, 0.1)],
    })
    assert.equal(moved.boxes[1], null)
    const { clipped, ...place } = moved.boxes[0]!
    assert.equal(clipped, true)
    assert.deepEqual(Object.values(place).map((value) => Math.round(value * 1000) / 1000), [0.4, 0.4, 0.3, 0.6])

    // The failing step is named by its place in the panel, counting disabled ones.
    const crop = step('crop', { x1: 50, y1: 50, x2: 10, y2: 10 })
    await assert.rejects(show('chart.png', [step('invert', {}, false), step('invert'), crop], []), { status: 422, message: /^Step 3 \(Crop\): / })
    await assert.rejects(preview(folder, 'chart.png', 'a'.repeat(64), { steps: [step('invert')] }), { status: 409 })
    await assert.rejects(preview(folder, '../chart.png', '', { steps: [step('invert')] }), { status: 403 })

    const dropped = new AbortController()
    const started = Date.now()
    setTimeout(() => dropped.abort(), 30)
    await assert.rejects(preview(folder, 'chart.png', '', { steps: [step('invert')] }, dropped.signal), { status: 503 })
    assert.ok(Date.now() - started < 1000)
    assert.deepEqual(await readFile(path.join(folder, 'chart.png')), before)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
})

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { OP_DEFINITIONS, createStep, toPipeline, type ParamValue } from '../../client/src/components/preprocess/types.ts'
import { pythonCandidates } from '../src/process.ts'

// The Preprocess panel and the Python pipeline describe the same steps. This runs each step the panel
// can add through the real pipeline, with its defaults and with every parameter at its limits.
const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file

test('disabled steps are left out and settings become Python arguments', () => {
  const step = (op: string) => createStep(OP_DEFINITIONS.find((def) => def.op === op)!)
  assert.deepEqual(toPipeline([step('letterbox'), { ...step('invert'), enabled: false }, step('clahe'), step('sobel')]), [
    { op: 'letterbox', canvas_size: [640, 640], color: 114 },
    { op: 'clahe', clip_limit: 2, tile_grid_size: [8, 8] },
    { op: 'sobel', dx: 1, dy: 0, ksize: 3 },
  ])
})

test('the Python pipeline accepts every step the panel can add', {
  skip: !existsSync(python) && 'Requires the workspace Python environment with OpenCV',
}, () => {
  const pipelines = OP_DEFINITIONS.flatMap((def) => {
    const step = createStep(def)
    const variants: Record<string, ParamValue>[] = def.params.flatMap((spec): Record<string, ParamValue>[] => {
      if (spec.kind === 'select') return spec.options.map(({ value }) => ({ [spec.key]: value }))
      if (spec.kind === 'boolean') return [{ [spec.key]: !spec.default }]
      return [{ [spec.key]: spec.min }, { [spec.key]: spec.max }]
    })
    // A crop needs its second corner past the first, so its corners can't go to their limits one by one.
    const usable = def.op === 'crop' ? [{ x2: 4096, y2: 4096 }] : variants
    return [{}, ...usable].map((change) => toPipeline([{ ...step, params: { ...step.params, ...change } }]))
  })
  const output = execFileSync(python, ['-c', `
import json, sys
import numpy as np
from vision import ImageProcessor
picture = np.random.default_rng(0).integers(0, 255, (120, 160, 3), np.uint8)
failures = []
for steps in json.load(sys.stdin):
    try:
        result = ImageProcessor(picture).apply_pipeline(steps)
        if not isinstance(result, ImageProcessor):
            failures.append([steps, "returned " + type(result).__name__])
    except Exception as error:
        failures.append([steps, str(error)])
print(json.dumps(failures))
`], { cwd: root, input: JSON.stringify(pipelines) })
  assert.deepEqual(JSON.parse(output.toString()), [])
})

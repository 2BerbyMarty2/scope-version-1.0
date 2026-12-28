import { findOpDefinition, parseSteps, toPipeline } from '@scope/shared/preprocessSteps'
import { annotationSave } from '@scope/shared/annotationSchema'
import { ImageRequestError, runImageModule } from './ProjectImages.ts'
import { defaultRunner, type Runner } from './process.ts'

export interface PreviewBox {
  x: number
  y: number
  width: number
  height: number
  // Part of the box was cut off by a crop.
  clipped: boolean
}

export interface ImagePreview {
  // The size after the steps. The picture itself may be smaller, to fit a screen.
  width: number
  height: number
  base64: string
  // A 16-bit image, whose contrast was stretched for this picture only.
  stretched?: boolean
  // Where the steps moved each box that was sent, in order. Null when none of it is left.
  boxes: (PreviewBox | null)[]
}

// Runs the enabled preprocessing steps on one image through the Python vision pipeline. Only the steps
// the Preprocess panel offers are accepted, with settings inside their limits.
export function imagePreview(projectRoot: string, run: Runner = defaultRunner) {
  return async (root: string, name: string, fingerprint: string, input: unknown, signal?: AbortSignal): Promise<ImagePreview> => {
    const { steps: rawSteps, boxes: rawBoxes = [] } = Object(input)
    const steps = parseSteps(rawSteps)
    if (!steps) throw new ImageRequestError(400, 'Check the preprocessing steps and their settings.')
    const boxes = annotationSave.shape.boxes.safeParse(rawBoxes)
    if (!boxes.success) throw new ImageRequestError(400, 'Check the boxes on this image.')
    const reply = await runImageModule(projectRoot, run, ['vision.project_preview', root, name, fingerprint], {
      timeout: 30_000, maxBuffer: 29 * 1024 * 1024, signal,
      input: JSON.stringify({ steps: toPipeline(steps), boxes: boxes.data.map((box) => [box.x, box.y, box.width, box.height]) }),
    }, (failure) => {
      // Python counts the enabled steps; the panel numbers them all.
      const step = typeof failure.step === 'number' ? steps.filter((entry) => entry.enabled)[failure.step] : undefined
      return step ? `Step ${steps.indexOf(step) + 1} (${findOpDefinition(step.op)?.label}): ${failure.message}` : undefined
    }) as Partial<ImagePreview> | undefined
    if (!Number.isSafeInteger(reply?.width) || !Number.isSafeInteger(reply?.height) || typeof reply?.base64 !== 'string' ||
      !Array.isArray(reply.boxes) || reply.boxes.length !== boxes.data.length) {
      throw new ImageRequestError(502, 'The local image service returned an invalid reply.')
    }
    return reply as ImagePreview
  }
}

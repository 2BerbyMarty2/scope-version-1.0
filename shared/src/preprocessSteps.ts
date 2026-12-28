// The preprocessing step registry. Op names and params mirror the real functions in
// vision/operations/ (see vision/README.md); `toPipeline` turns the configured steps into what
// `apply_pipeline` accepts. The server uses `parseSteps` and `toPipeline` to run them on an open image
// (server/src/ImagePreview.ts), and server/test/preprocess.contract.test.ts runs every step.

export type ParamValue = number | string | boolean

interface NumberParamSpec {
  kind: 'number'
  key: string
  label: string
  min: number
  max: number
  step: number
  default: number
}

// A kernel-size-style param that OpenCV requires to be odd.
interface OddNumberParamSpec {
  kind: 'oddNumber'
  key: string
  label: string
  min: number
  max: number
  default: number
}

interface SelectParamSpec {
  kind: 'select'
  key: string
  label: string
  options: { value: string; label: string }[]
  default: string
}

interface BooleanParamSpec {
  kind: 'boolean'
  key: string
  label: string
  default: boolean
}

export type ParamSpec = NumberParamSpec | OddNumberParamSpec | SelectParamSpec | BooleanParamSpec

export type OpCategory = 'color' | 'enhancement' | 'filters' | 'threshold' | 'morphology' | 'geometry' | 'edges'

export const CATEGORY_LABELS: Record<OpCategory, string> = {
  color: 'Color',
  enhancement: 'Enhancement',
  filters: 'Filters',
  threshold: 'Threshold',
  morphology: 'Morphology',
  geometry: 'Geometry',
  edges: 'Edges',
}

export interface OpDefinition {
  // The operation's name in the Python pipeline (vision/pipeline/pipeline.py).
  op: string
  label: string
  category: OpCategory
  description: string
  params: ParamSpec[]
  // The Python arguments for these settings, when they differ from the settings themselves.
  toArguments?: (values: Record<string, ParamValue>) => Record<string, ParamValue | number[]>
  // How this step can approximate itself on the practice sample, if at all. Project images go through
  // Python instead (useProcessedImage). Most
  // steps (threshold, morphology, resize/crop, edge detection…) have no honest CSS equivalent
  // and stay list-only rather than fake a visual.
  preview?: {
    kind: 'filter' | 'transform'
    css: (values: Record<string, ParamValue>) => string
  }
}

const MORPH_OPS: { op: string; label: string; description: string }[] = [
  { op: 'erode', label: 'Erode', description: 'Shrinks bright regions.' },
  { op: 'dilate', label: 'Dilate', description: 'Grows bright regions.' },
  { op: 'opening', label: 'Opening', description: 'Erode then dilate — removes small bright specks.' },
  { op: 'closing', label: 'Closing', description: 'Dilate then erode — fills small dark gaps.' },
]

export const OP_DEFINITIONS: OpDefinition[] = [
  // Color
  {
    op: 'grayscale',
    label: 'Grayscale',
    category: 'color',
    description: 'Converts the image to a single grayscale channel.',
    params: [],
    preview: { kind: 'filter', css: () => 'grayscale(1)' },
  },

  // Enhancement
  {
    op: 'brightness_contrast',
    label: 'Brightness / Contrast',
    category: 'enhancement',
    description: 'Shifts brightness and scales contrast.',
    params: [
      { kind: 'number', key: 'brightness', label: 'Brightness', min: -100, max: 100, step: 1, default: 0 },
      { kind: 'number', key: 'contrast', label: 'Contrast', min: 0, max: 3, step: 0.1, default: 1 },
    ],
    preview: {
      kind: 'filter',
      css: (v) => `brightness(${1 + Number(v.brightness) / 100}) contrast(${Number(v.contrast)})`,
    },
  },
  {
    op: 'gamma',
    label: 'Gamma correction',
    category: 'enhancement',
    description: 'Applies gamma correction to the pixel values.',
    params: [{ kind: 'number', key: 'value', label: 'Gamma', min: 0.1, max: 3, step: 0.1, default: 1 }],
  },
  {
    op: 'equalize_histogram',
    label: 'Histogram equalization',
    category: 'enhancement',
    description: 'Spreads out the intensity histogram for more even contrast.',
    params: [],
  },
  {
    op: 'clahe',
    label: 'CLAHE',
    category: 'enhancement',
    description: 'Adaptive contrast in local tiles — helps with uneven outdoor lighting.',
    params: [
      { kind: 'number', key: 'clip_limit', label: 'Clip limit', min: 0.5, max: 10, step: 0.5, default: 2 },
      { kind: 'number', key: 'tile_grid_size', label: 'Tile size (N×N)', min: 2, max: 32, step: 1, default: 8 },
    ],
    toArguments: ({ tile_grid_size, ...rest }) => ({ ...rest, tile_grid_size: [Number(tile_grid_size), Number(tile_grid_size)] }),
  },
  {
    op: 'invert',
    label: 'Invert',
    category: 'enhancement',
    description: 'Inverts every pixel value.',
    params: [],
    preview: { kind: 'filter', css: () => 'invert(1)' },
  },

  // Filters
  {
    op: 'gaussian_blur',
    label: 'Gaussian blur',
    category: 'filters',
    description: 'Smooths the image with a Gaussian kernel.',
    params: [
      { kind: 'oddNumber', key: 'ksize', label: 'Kernel size', min: 1, max: 31, default: 5 },
      { kind: 'number', key: 'sigma_x', label: 'Sigma', min: 0, max: 10, step: 0.1, default: 0 },
    ],
    preview: { kind: 'filter', css: (v) => `blur(${Number(v.ksize) / 2}px)` },
  },
  {
    op: 'median_blur',
    label: 'Median blur',
    category: 'filters',
    description: 'Removes salt-and-pepper noise by taking the median in each neighborhood.',
    params: [{ kind: 'oddNumber', key: 'ksize', label: 'Kernel size', min: 3, max: 31, default: 5 }],
    preview: { kind: 'filter', css: (v) => `blur(${Number(v.ksize) / 2}px)` },
  },
  {
    op: 'bilateral_filter',
    label: 'Bilateral filter',
    category: 'filters',
    description: 'Edge-preserving smoothing — blurs flat regions while keeping edges sharp.',
    params: [
      { kind: 'number', key: 'diameter', label: 'Diameter', min: 1, max: 25, step: 1, default: 9 },
      { kind: 'number', key: 'sigma_color', label: 'Sigma color', min: 1, max: 200, step: 1, default: 75 },
      { kind: 'number', key: 'sigma_space', label: 'Sigma space', min: 1, max: 200, step: 1, default: 75 },
    ],
  },
  {
    op: 'sharpen',
    label: 'Sharpen',
    category: 'filters',
    description: 'Unsharp-mask sharpening.',
    params: [
      { kind: 'number', key: 'amount', label: 'Amount', min: 0, max: 5, step: 0.1, default: 1 },
      { kind: 'number', key: 'sigma', label: 'Sigma', min: 0.1, max: 5, step: 0.1, default: 1 },
    ],
  },

  // Threshold
  {
    op: 'threshold',
    label: 'Binary threshold',
    category: 'threshold',
    description: 'Pixels above the value become white, the rest black.',
    params: [
      { kind: 'number', key: 'value', label: 'Threshold', min: 0, max: 255, step: 1, default: 127 },
      { kind: 'number', key: 'max_value', label: 'Max value', min: 0, max: 255, step: 1, default: 255 },
    ],
  },
  {
    op: 'otsu',
    label: "Otsu's threshold",
    category: 'threshold',
    description: 'Picks the threshold automatically from the image histogram.',
    params: [{ kind: 'boolean', key: 'inverse', label: 'Inverse', default: false }],
  },
  {
    op: 'adaptive_threshold',
    label: 'Adaptive threshold',
    category: 'threshold',
    description: 'Thresholds each region against its own local neighborhood.',
    params: [
      { kind: 'oddNumber', key: 'block_size', label: 'Block size', min: 3, max: 99, default: 11 },
      { kind: 'number', key: 'constant', label: 'Constant', min: -50, max: 50, step: 1, default: 2 },
    ],
  },

  // Morphology
  ...MORPH_OPS.map(
    ({ op, label, description }): OpDefinition => ({
      op,
      label,
      category: 'morphology',
      description,
      params: [
        { kind: 'oddNumber', key: 'ksize', label: 'Kernel size', min: 1, max: 31, default: 3 },
        { kind: 'number', key: 'iterations', label: 'Iterations', min: 1, max: 10, step: 1, default: 1 },
        {
          kind: 'select',
          key: 'shape',
          label: 'Kernel shape',
          options: [
            { value: 'rect', label: 'Rectangle' },
            { value: 'ellipse', label: 'Ellipse' },
            { value: 'cross', label: 'Cross' },
          ],
          default: 'rect',
        },
      ],
    }),
  ),

  // Geometry
  {
    op: 'resize',
    label: 'Resize',
    category: 'geometry',
    description: 'Resizes to an exact width and height.',
    params: [
      { kind: 'number', key: 'width', label: 'Width', min: 16, max: 4096, step: 1, default: 640 },
      { kind: 'number', key: 'height', label: 'Height', min: 16, max: 4096, step: 1, default: 640 },
    ],
  },
  {
    op: 'letterbox',
    label: 'Letterbox',
    category: 'geometry',
    description: 'Resizes to fit a canvas without distortion, padding the rest — the shape a YOLO model expects.',
    params: [
      { kind: 'number', key: 'width', label: 'Canvas width', min: 16, max: 4096, step: 1, default: 640 },
      { kind: 'number', key: 'height', label: 'Canvas height', min: 16, max: 4096, step: 1, default: 640 },
      { kind: 'number', key: 'color', label: 'Pad color (0–255)', min: 0, max: 255, step: 1, default: 114 },
    ],
    toArguments: ({ width, height, ...rest }) => ({ ...rest, canvas_size: [Number(width), Number(height)] }),
  },
  {
    op: 'crop',
    label: 'Crop',
    category: 'geometry',
    description: 'Crops to a rectangle.',
    params: [
      { kind: 'number', key: 'x1', label: 'X1', min: 0, max: 4096, step: 1, default: 0 },
      { kind: 'number', key: 'y1', label: 'Y1', min: 0, max: 4096, step: 1, default: 0 },
      { kind: 'number', key: 'x2', label: 'X2', min: 0, max: 4096, step: 1, default: 100 },
      { kind: 'number', key: 'y2', label: 'Y2', min: 0, max: 4096, step: 1, default: 100 },
    ],
  },
  {
    op: 'flip_horizontal',
    label: 'Flip horizontal',
    category: 'geometry',
    description: 'Mirrors the image left-to-right.',
    params: [],
    preview: { kind: 'transform', css: () => 'scaleX(-1)' },
  },
  {
    op: 'flip_vertical',
    label: 'Flip vertical',
    category: 'geometry',
    description: 'Mirrors the image top-to-bottom.',
    params: [],
    preview: { kind: 'transform', css: () => 'scaleY(-1)' },
  },
  {
    op: 'rotate',
    label: 'Rotate',
    category: 'geometry',
    description: 'Rotates by an angle. Positive turns counterclockwise. Boxes grow to fit around the turned object.',
    params: [{ kind: 'number', key: 'angle', label: 'Angle (°)', min: -180, max: 180, step: 1, default: 0 }],
    preview: { kind: 'transform', css: (v) => `rotate(${-Number(v.angle)}deg)` },
  },

  // Edges
  {
    op: 'canny',
    label: 'Canny edge detection',
    category: 'edges',
    description: 'Detects edges using the Canny algorithm.',
    params: [
      { kind: 'number', key: 'threshold1', label: 'Threshold 1', min: 0, max: 500, step: 1, default: 100 },
      { kind: 'number', key: 'threshold2', label: 'Threshold 2', min: 0, max: 500, step: 1, default: 200 },
    ],
  },
  {
    op: 'sobel',
    label: 'Sobel',
    category: 'edges',
    description: 'Gradient-based edges. X finds vertical edges, Y horizontal ones.',
    params: [
      // One choice instead of separate dx and dy, because Sobel rejects both being 0.
      {
        kind: 'select',
        key: 'direction',
        label: 'Derivative',
        options: [
          { value: 'x', label: 'X' },
          { value: 'y', label: 'Y' },
          { value: 'xy', label: 'X + Y' },
        ],
        default: 'x',
      },
      { kind: 'oddNumber', key: 'ksize', label: 'Kernel size', min: 1, max: 31, default: 3 },
    ],
    toArguments: ({ direction, ...rest }) => ({ ...rest, dx: direction === 'y' ? 0 : 1, dy: direction === 'x' ? 0 : 1 }),
  },
]

export function findOpDefinition(op: string): OpDefinition | undefined {
  return OP_DEFINITIONS.find((d) => d.op === op)
}

export interface PipelineStep {
  id: string
  op: string
  enabled: boolean
  params: Record<string, ParamValue>
}

export function createStep(def: OpDefinition): PipelineStep {
  return {
    id: crypto.randomUUID(),
    op: def.op,
    enabled: true,
    params: Object.fromEntries(def.params.map((p) => [p.key, p.default])),
  }
}

// Checks steps that came from the browser: known operations only, each setting of the right kind and
// inside its limits. Null when anything is off.
export function parseSteps(input: unknown): Omit<PipelineStep, 'id'>[] | null {
  if (!Array.isArray(input) || input.length > 50) return null
  const steps: Omit<PipelineStep, 'id'>[] = []
  for (const entry of input) {
    const def = findOpDefinition(entry?.op)
    if (!def || typeof entry.enabled !== 'boolean') return null
    const params: Record<string, ParamValue> = {}
    for (const spec of def.params) {
      const value = entry.params?.[spec.key]
      const valid =
        spec.kind === 'boolean' ? typeof value === 'boolean'
        : spec.kind === 'select' ? spec.options.some((option) => option.value === value)
        : Number.isFinite(value) && value >= spec.min && value <= spec.max &&
          (spec.kind === 'oddNumber' ? value % 2 === 1 : !Number.isInteger(spec.step) || Number.isInteger(value))
      if (!valid) return null
      params[spec.key] = value
    }
    steps.push({ op: def.op, enabled: entry.enabled, params })
  }
  return steps
}

// The enabled steps, in order, as `ImageProcessor.apply_pipeline` takes them.
export function toPipeline(steps: Omit<PipelineStep, 'id'>[]) {
  return steps.filter((step) => step.enabled).map(({ op, params }) => ({
    op, ...(findOpDefinition(op)?.toArguments?.(params) ?? params),
  }))
}

// The live sample-image preview: a CSS filter/transform built from whichever enabled steps
// can honestly approximate themselves, in pipeline order.
export function computePreviewStyle(steps: PipelineStep[]): { filter?: string; transform?: string } {
  const filters: string[] = []
  const transforms: string[] = []
  for (const step of steps) {
    if (!step.enabled) continue
    const preview = findOpDefinition(step.op)?.preview
    if (!preview) continue
    const css = preview.css(step.params)
    if (preview.kind === 'filter') filters.push(css)
    else transforms.push(css)
  }
  return {
    filter: filters.length > 0 ? filters.join(' ') : undefined,
    transform: transforms.length > 0 ? transforms.join(' ') : undefined,
  }
}

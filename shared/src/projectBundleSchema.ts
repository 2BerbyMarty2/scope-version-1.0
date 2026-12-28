import { z } from 'zod'
import { annotationSave } from './annotationSchema.ts'
import { graphContent } from './graphSchema.ts'
import { parseSteps } from './preprocessSteps.ts'
import { projectRecord } from './projectSchema.ts'

// One project as a JSON file: its record, labels, recipes and graph, and a summary of its training
// runs and exports. Never image bytes or model weights. Directory paths are kept as written; on
// another computer they are only metadata until the user assigns the local folders.

export const BUNDLE_VERSION = 1
// The largest file that is written or accepted.
export const MAX_BUNDLE_BYTES = 50 * 1024 * 1024

const id = z.string().min(1).max(160)
// Ids that end up in a request's path. A file is untrusted: "../" there would reach another project.
const PATH_ID = /^(?!\.{1,2}$)[A-Za-z0-9._-]{1,160}$/
const text = z.string().max(4096)
const count = z.number().int().nonnegative()
const revision = z.number().int().positive()

const image = z.object({
  directoryId: id,
  directoryPath: z.string().min(1).max(4096),
  name: z.string().min(1).max(1024),
  fingerprint: annotationSave.shape.fingerprint,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  sourceRevision: z.string().max(300).nullable(),
  // A listed image was reviewed; no boxes means it was confirmed empty.
  boxes: annotationSave.shape.boxes,
})

const recipe = z.object({
  id,
  name: z.string().trim().min(1).max(60),
  revision,
  revisions: z.array(z.object({
    revision,
    savedAt: z.string().max(40),
    steps: z.unknown().transform((value, context) => {
      const steps = parseSteps(value)
      if (steps?.length) return steps
      context.addIssue({ code: 'custom', message: 'Unknown preprocessing step or setting.' })
      return z.NEVER
    }),
  })).min(1).max(10_000),
})

// What a training run or export was, for reference. Importing does not restore them: their files stay
// on the computer that made them.
const run = z.object({
  createdAt: text, modelId: text, datasetName: text,
  epochs: count, imageSize: count, batch: count, seed: count,
})

const datasetExport = z.object({
  createdAt: text, name: text, path: text, seed: count,
  classes: z.array(text).max(500),
  images: count,
})

export const projectBundleSchema = z.object({
  schemaVersion: z.literal(BUNDLE_VERSION),
  exportedAt: z.string().max(40),
  project: projectRecord,
  // `revision` is 0 when no labels were ever saved.
  classes: z.object({ revision: count, classes: annotationSave.shape.classes }),
  images: z.array(image).max(200_000),
  recipes: z.array(recipe).max(1000),
  graph: z.object({ revision: count, content: graphContent.nullable() }),
  runs: z.array(run).max(10_000),
  exports: z.array(datasetExport).max(10_000),
}).superRefine((bundle, context) => {
  const fail = (message: string, path: (string | number)[]) => context.addIssue({ code: 'custom', message, path })
  const distinct = (values: (string | number)[]) => new Set(values).size === values.length
  if (!PATH_ID.test(bundle.project.id)) fail('The project ID is not usable.', ['project', 'id'])
  if (!bundle.recipes.every((entry) => PATH_ID.test(entry.id))) fail('A recipe ID is not usable.', ['recipes'])
  const classes = new Set(bundle.classes.classes.map((entry) => entry.id))
  if (classes.size !== bundle.classes.classes.length) fail('Class IDs repeat.', ['classes'])
  if (!distinct(bundle.images.map((entry) => JSON.stringify([entry.directoryId, entry.directoryPath, entry.name])))) {
    fail('An image is listed twice.', ['images'])
  }
  bundle.images.forEach((entry, index) => {
    if (!distinct(entry.boxes.map((box) => box.id)) ||
      entry.boxes.some((box) => !classes.has(box.classId) || box.x + box.width > 1.000000001 || box.y + box.height > 1.000000001)) {
      fail('Each box must fit its image and refer to a class.', ['images', index])
    }
  })
  if (!distinct(bundle.recipes.map((entry) => entry.id)) || !distinct(bundle.recipes.map((entry) => entry.name.toLowerCase()))) {
    fail('A recipe is listed twice.', ['recipes'])
  }
  bundle.recipes.forEach((entry, index) => {
    const revisions = entry.revisions.map((saved) => saved.revision)
    if (!distinct(revisions) || !revisions.includes(entry.revision)) fail('Check the recipe revisions.', ['recipes', index])
  })
})

export type ProjectBundle = z.infer<typeof projectBundleSchema>

// `preview` changes nothing. `import` keeps the ids and skips a project that is already here;
// `copy` imports it beside that one, under new ids.
export const bundleImportRequest = z.object({
  action: z.enum(['preview', 'import', 'copy']),
  bundle: z.unknown(),
})

export type BundleAction = z.infer<typeof bundleImportRequest>['action']

export interface BundlePreview {
  name: string
  // What an existing project shares with this one.
  conflicts: ('id' | 'name')[]
  directories: string[]
  classes: number
  images: number
  boxes: number
  recipes: number
  flows: number
  // In the file, but not restored.
  runs: number
  exports: number
}

export interface BundleImportReply extends BundlePreview {
  // Null for a preview, and when a duplicate was skipped.
  imported: { id: string; name: string } | null
}

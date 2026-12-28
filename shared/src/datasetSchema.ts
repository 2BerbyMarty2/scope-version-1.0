import { z } from 'zod'

// What the export screen sends. A grant is a folder confirmed in the system picker (see project-images.ts).
const folder = z.object({ directory: z.string().min(1).max(160), grant: z.string().min(1).max(160) })
// Where to save: any folder confirmed in the picker for saving (`choose-destination`).
const destination = folder.pick({ grant: true })
const share = z.number().int().min(0).max(100)

export const datasetCheckRequest = z.object({
  project: z.string().min(1).max(160),
  sources: z.array(folder).min(1).max(50)
    .refine((list) => new Set(list.map((entry) => entry.directory)).size === list.length),
})

export const findExportsRequest = z.object({ project: z.string().min(1).max(160), ...folder.shape })

export const datasetExportRequest = datasetCheckRequest.extend({
  destination,
  split: z.object({ train: share.min(1), val: share.min(1), test: share })
    .refine(({ train, val, test }) => train + val + test === 100),
  seed: z.number().int().min(0).max(2 ** 31 - 1),
  // Images whose names differ only in their last number stay in one split.
  keepFrames: z.boolean(),
  // Leave out images that are missing, changed or unreadable, instead of stopping.
  skipProblems: z.boolean(),
  recipe: z.object({ id: z.string().min(1).max(160), revision: z.number().int().positive() }).nullable(),
})

export type DatasetExportRequest = z.infer<typeof datasetExportRequest>
export type DatasetSplit = 'train' | 'val' | 'test'
export type DatasetProblem = 'missing' | 'changed' | 'unreadable' | 'invalid'

export interface DatasetCheck {
  // Ready to export: with boxes, and confirmed empty.
  labeled: number
  empty: number
  unreviewed: number
  problemCount: number
  // The first ones only, so a moved folder doesn't make a huge reply.
  problems: { directory: string; name: string; reason: DatasetProblem }[]
  classes: { id: string; name: string; color: string; images: number; boxes: number }[]
}

export interface DatasetResult {
  name: string
  path: string
  // `boxes` has one count per class, in the project's class order.
  counts: Partial<Record<DatasetSplit, { images: number; boxes: number[] }>>
  classes: string[]
  leftOut: number
  cutBoxes: number
  droppedBoxes: number
}

// A finished export, as the project remembers it.
export interface SavedExport extends DatasetResult {
  id: string
  createdAt: string
  split: Record<DatasetSplit, number>
  seed: number
  recipe: { name: string; revision: number } | null
  // Whether the dataset is still where it was saved.
  present: boolean
}

// What the export screen gets back. `listed` is false when the files are fine but the project could not record them.
export type DatasetReply = DatasetResult & { listed: boolean }

export interface DatasetProgress {
  phase: 'check' | 'write'
  done: number
  total: number
}

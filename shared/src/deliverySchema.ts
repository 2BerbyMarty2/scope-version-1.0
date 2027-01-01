import { z } from 'zod'

// Output delivery schemas (Plan 18.3): named image/label folder delivery and streamed ZIP downloads,
// plus reusable per-project organize/naming defaults.

const folder = z.object({ directory: z.string().min(1).max(160), grant: z.string().min(1).max(160) })

export const deliveryContentSchema = z.enum(['both', 'images', 'labels'])
export type DeliveryContent = z.infer<typeof deliveryContentSchema>

export const deliveryLayoutSchema = z.enum(['flat', 'by-folder'])
export type DeliveryLayout = z.infer<typeof deliveryLayoutSchema>

export const outputDefaultsSchema = z.object({
  folderName: z.string().trim().min(1).max(60),
  layout: deliveryLayoutSchema,
  pattern: z.string().trim().min(1).max(120),
  startIndex: z.number().int().min(0).max(999_999),
  padding: z.number().int().min(0).max(8),
  content: deliveryContentSchema,
})
export type OutputDefaults = z.infer<typeof outputDefaultsSchema>

export function defaultOutputSettings(projectName: string): OutputDefaults {
  const slug = projectName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'output'
  return {
    folderName: slug,
    layout: 'flat',
    pattern: '{stem}',
    startIndex: 1,
    padding: 4,
    content: 'both',
  }
}

export const deliveryPreviewRequest = z.object({
  project: z.string().min(1).max(160),
  sources: z.array(folder).min(1).max(50)
    .refine((list) => new Set(list.map((entry) => entry.directory)).size === list.length),
  content: deliveryContentSchema,
  recipe: z.object({ id: z.string().min(1).max(160), revision: z.number().int().positive() }).nullable(),
  folderName: z.string().max(60),
  layout: deliveryLayoutSchema,
  pattern: z.string().max(120),
  startIndex: z.number().int().min(0).max(999_999),
  padding: z.number().int().min(0).max(8),
  skipProblems: z.boolean().default(false),
})
export type DeliveryPreviewRequest = z.infer<typeof deliveryPreviewRequest>

export const deliveryTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('project') }),
  z.object({ kind: z.literal('folder'), grant: z.string().min(1).max(160) }),
  z.object({ kind: z.literal('zip') }),
])
export type DeliveryTarget = z.infer<typeof deliveryTargetSchema>

export const expectedDeliveryItemSchema = z.object({
  directory: z.string().min(1).max(160),
  name: z.string().min(1).max(1024),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  outStem: z.string().min(1).max(200),
  outSubdir: z.string().max(120),
})
export type ExpectedDeliveryItem = z.infer<typeof expectedDeliveryItemSchema>

export const deliveryExportRequest = deliveryPreviewRequest.extend({
  target: deliveryTargetSchema,
  confirmedAffectedReview: z.boolean().default(false),
  expectedItems: z.array(expectedDeliveryItemSchema).min(1).max(200_000),
})
export type DeliveryExportRequest = z.infer<typeof deliveryExportRequest>

export interface DeliveryPreviewEntry {
  directory: string
  sourceFolder: string
  sourceName: string
  fingerprint: string
  width: number
  height: number
  outWidth: number
  outHeight: number
  outStem: string
  outSubdir: string
  outImagePath: string | null
  outLabelPath: string | null
  reviewed: boolean
  boxCount: number
  cutBoxes: number
  droppedBoxes: number
  estimatedBytes: number
  error?: string
}

export interface DeliveryPreviewProblem {
  directory: string
  sourceFolder: string
  name: string
  reason: 'missing' | 'changed' | 'unreadable' | 'invalid'
}

export interface DeliveryPreview {
  folderName: string
  folderError?: string
  patternError?: string
  items: DeliveryPreviewEntry[]
  problems: DeliveryPreviewProblem[]
  problemCount: number
  includedCount: number
  labeledCount: number
  emptyCount: number
  unreviewedCount: number
  cutBoxes: number
  droppedBoxes: number
  affectedImages: { directory: string; sourceFolder: string; name: string; cutBoxes: number; droppedBoxes: number }[]
  estimatedBytes: number
  classes: { id: string; name: string; color: string; boxes: number; images: number }[]
  collisions: string[]
  valid: boolean
}

export interface DeliveryResult {
  name: string
  target: 'project' | 'folder' | 'zip'
  path?: string
  zipId?: string
  downloadName?: string
  content: DeliveryContent
  imageCount: number
  labelCount: number
  emptyLabelCount: number
  leftOut: number
  cutBoxes: number
  droppedBoxes: number
  totalBytes: number
  classes: string[]
}

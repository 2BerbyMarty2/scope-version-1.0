import { z } from 'zod'
import { exportFormat, type DatasetSplit } from './datasetSchema.ts'

const count = z.number().int().nonnegative()
const share = count.max(100)
const fileName = z.string().min(1).max(255).regex(/^[^/\\\0]+$/).refine((name) => name !== '.' && name !== '..')
const splitName = z.enum(['train', 'val', 'test'])
const splitCount = z.strictObject({ images: count, boxes: z.array(count) })

// What dataset_export/dataset.py writes.
export const manifestSchema = z.strictObject({
  manifestVersion: z.literal(1),
  // Missing in manifests from before there was a choice, which are all YOLO.
  format: exportFormat.optional(),
  createdAt: z.string().max(40).refine((value) => Number.isFinite(Date.parse(value))),
  project: z.strictObject({ id: z.string().min(1).max(160), name: z.string().max(200) }),
  classes: z.array(z.strictObject({ id: z.string().max(160), name: z.string().max(200) })).min(1).max(10_000),
  annotationRevision: count,
  // The whole saved recipe. Only its name and revision are kept.
  recipe: z.object({ name: z.string().max(200), revision: z.number().int().positive() }).nullable(),
  split: z.strictObject({ train: share, val: share, test: share }),
  seed: count,
  keepFrames: z.boolean(),
  counts: z.strictObject({ train: splitCount, val: splitCount, test: splitCount.optional() }),
  leftOut: z.array(z.strictObject({ name: z.string(), reason: z.string() })),
  images: z.array(z.strictObject({
    file: fileName, split: splitName, width: count, height: count, sha256: z.string().regex(/^[a-f0-9]{64}$/),
    boxes: count, cutBoxes: count, droppedBoxes: count,
    source: z.strictObject({ folder: z.string(), name: z.string(), fingerprint: z.string() }),
  })),
}).refine(({ classes, counts, images }) =>
  Object.values(counts).every((entry) => entry!.boxes.length === classes.length) &&
  (['train', 'val', 'test'] satisfies DatasetSplit[]).every((split) => {
    const inSplit = images.filter((image) => image.split === split)
    return inSplit.length === (counts[split]?.images ?? 0) &&
      inSplit.reduce((sum, image) => sum + image.boxes, 0) === (counts[split]?.boxes.reduce((a, b) => a + b, 0) ?? 0)
  }))

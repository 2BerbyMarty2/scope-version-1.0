import { z } from 'zod'

// Which model to try. The server finds its weights itself; a path is never sent.
export const predictionRequest = z.object({
  modelId: z.string().max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i),
}).strict()

const fraction = z.number().min(0).max(1)

export const predictionSchema = z.object({
  modelId: z.string(),
  // The first 12 characters of the weights file's SHA-256.
  revision: z.string(),
  device: z.enum(['cpu', 'mps', 'cuda']),
  // Time the model took on this image, without loading it.
  ms: z.number().nonnegative(),
  // The size of the upright image.
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  // The model's class names; a box's classIndex points into this list.
  classes: z.array(z.string()),
  // Fractions of the upright image from its top left, like saved boxes. Highest confidence first.
  boxes: z.array(z.object({
    classIndex: z.number().int().nonnegative(),
    confidence: fraction,
    x: fraction,
    y: fraction,
    width: fraction.positive(),
    height: fraction.positive(),
  })).max(300),
})

export type Prediction = z.infer<typeof predictionSchema>
export type PredictedBox = Prediction['boxes'][number]

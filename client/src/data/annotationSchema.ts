import { z } from 'zod'

const id = z.string().min(1).max(160)
const fraction = z.number().min(0).max(1)

export const annotationSave = z.object({
  revision: z.number().int().nonnegative(),
  reviewed: z.boolean().default(true),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  classes: z.array(z.object({
    id,
    name: z.string().trim().min(1).max(100),
    color: z.string().regex(/^#[a-f0-9]{6}$/i),
  })).max(500),
  boxes: z.array(z.object({
    id,
    classId: id,
    x: fraction, y: fraction,
    width: fraction.gt(0), height: fraction.gt(0),
  })).max(4000),
})

export interface ImageSource {
  fingerprint: string
  sourceRevision: string
  width: number
  height: number
}

export interface ImageIdentity {
  projectId: string
  directoryId: string
  directoryPath: string
  name: string
}

export interface ImageAnnotations extends ImageSource {
  revision: number
  classes: z.infer<typeof annotationSave>['classes']
  boxes: z.infer<typeof annotationSave>['boxes']
  reviewed: boolean
  sourceChanged: boolean
}

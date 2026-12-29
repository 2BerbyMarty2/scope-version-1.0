import { z } from 'zod'
import { outputDefaultsSchema } from './deliverySchema.ts'
import { projectWorkflowSchema } from './workflowSchema.ts'

const id = z.string().min(1).max(160)
export const projectFields = z.object({
  name: z.string().trim().min(1).max(60),
  description: z.string().max(2000).optional(),
  purpose: z.string().max(300).optional(),
  tags: z.array(z.string().trim().min(1).max(60)).max(30).optional(),
  modelIds: z.array(id).max(500),
  directories: z.array(z.object({
    id,
    path: z.string().min(1).max(4096).refine((value) => !value.includes('\0')),
    access: z.enum(['read', 'write', 'both']),
  })).max(200),
  defaultImageDirectoryId: id.nullable().optional(),
  workflow: projectWorkflowSchema.nullable().optional(),
  outputDefaults: outputDefaultsSchema.nullable().optional(),
})

export const projectRecord = projectFields.extend({
  id,
  createdAt: z.string().max(40).refine((value) => Number.isFinite(Date.parse(value))),
})

export type ProjectInput = z.input<typeof projectFields>

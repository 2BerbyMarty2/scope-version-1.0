import { z } from 'zod'
import type { OutputDefaults } from './deliverySchema.ts'
import { downloadSource } from './modelFilesSchema.ts'
import type { ProjectWorkflow } from './workflowSchema.ts'

// What a project may do with a directory assigned to it: take data from it, save to it, or both.
export type DirectoryAccess = 'read' | 'write' | 'both'

export const DIRECTORY_ACCESS_LABELS: Record<DirectoryAccess, string> = {
  read: 'Read from',
  write: 'Save to',
  both: 'Read & save',
}

// One line on what each choice means; shown in menus, under the choice and as hover text.
export const DIRECTORY_ACCESS_HINTS: Record<DirectoryAccess, string> = {
  read: 'Takes data, such as images, from this directory',
  write: 'Saves results, such as labels and exports, to this directory',
  both: 'Takes data from this directory and saves results to it',
}

// A directory on disk assigned to a project, with what the project may do with it.
export interface ProjectDirectory {
  id: string
  path: string
  access: DirectoryAccess
}

export interface Project {
  id: string
  name: string
  createdAt: string
  // Ids of the models assigned to this project (see client/src/data/models.ts).
  modelIds: string[]
  // Directories assigned to this project, each one its own object.
  directories: ProjectDirectory[]
  description?: string
  purpose?: string
  tags?: string[]
  defaultImageDirectoryId?: string
  workflow?: ProjectWorkflow
  outputDefaults?: OutputDefaults
}

export const modelTypeSchema = z.enum(['detection', 'segmentation', 'classification'])
export type ModelType = z.infer<typeof modelTypeSchema>

export const MODEL_TYPE_LABELS: Record<ModelType, string> = {
  detection: 'Object detection',
  segmentation: 'Segmentation',
  classification: 'Classification',
}

// Standard models are the pre-trained ones from the catalog; trained models are the ones you made.
export const modelKindSchema = z.enum(['standard', 'trained'])
export type ModelKind = z.infer<typeof modelKindSchema>

export const MODEL_KIND_LABELS: Record<ModelKind, string> = {
  standard: 'Standard',
  trained: 'Trained',
}

// Whether the current version of S.C.O.P.E. can work with a model.
export const supportStatusSchema = z.enum(['supported', 'partial', 'unsupported'])
export type SupportStatus = z.infer<typeof supportStatusSchema>

const supportSchema = z.object({
  status: supportStatusSchema,
  reason: z.string().min(1),
})
export type ModelSupport = z.infer<typeof supportSchema>

const linkSchema = z.object({ label: z.string().min(1), url: z.string().url() })
export type ModelLink = z.infer<typeof linkSchema>

// The shape of one file in the repo's model-info/ folder.
export const modelInfoSchema = z.object({
  schemaVersion: z.literal(1),
  // Position in the list (lower comes first).
  order: z.number(),
  id: z.string().min(1),
  name: z.string().min(1),
  type: modelTypeSchema,
  description: z.string(),
  size: z.string(),
  kind: modelKindSchema.default('standard'),
  // For a trained model: the id of the model it was trained from.
  // Where the weights come from. Only entries whose size and checksum were recorded have one.
  download: downloadSource.optional(),
  basedOn: z.string().optional(),
  // Standard models need one. A trained model without one inherits its base model's.
  support: supportSchema.optional(),
  details: z.object({
    summary: z.string(),
    architecture: z.string(),
    parameters: z.string(),
    inputSize: z.string(),
    format: z.string(),
    classes: z.string(),
    license: z.string(),
    source: z.string(),
    metric: z.object({ label: z.string(), value: z.string() }).optional(),
  }),

  // Everything below is optional. It fills in the model's own page.
  // The family the model belongs to, e.g. "ResNet". Models of the same family and type are listed together.
  family: z.string().optional(),
  about: z
    .object({
      overview: z.array(z.string()).min(1),
      bestFor: z.array(z.string()),
      strengths: z.array(z.string()),
      limitations: z.array(z.string()),
    })
    .optional(),
  origin: z
    .object({
      year: z.number().int(),
      authors: z.string(),
      trainedOn: z.string(),
      // When a trained model was trained (free text, e.g. "2026-03-30").
      trainedAt: z.string().optional(),
      // For a trained model: the id of the earlier version it replaces.
      previousVersion: z.string().optional(),
      // `label` is the paper's title.
      paper: linkSchema.optional(),
    })
    .optional(),
  // More figures beyond `details.metric`, e.g. top-5 accuracy, GFLOPS, speed.
  benchmarks: z.array(z.object({ label: z.string(), value: z.string() })).optional(),
  // Where the figures come from.
  figuresFrom: z.string().optional(),
  licenseNote: z.string().optional(),
  links: z.array(linkSchema).optional(),
}).superRefine((m, ctx) => {
  if (m.kind === 'standard' && !m.support) {
    ctx.addIssue({ code: 'custom', path: ['support'], message: 'a standard model needs a support block' })
  }
  if (m.kind === 'trained' && !m.support && !m.basedOn) {
    ctx.addIssue({ code: 'custom', path: ['support'], message: 'a trained model needs a support block, or a basedOn model to inherit it from' })
  }
})
export type ModelInfo = z.infer<typeof modelInfoSchema>

// A model is "onboarded" when it has its own folder in models/ (`hasFolder`), but it
// still has to be downloaded: it only counts as downloaded once that folder holds a
// weights file. Neither is stored in the info files; both come from what is on disk.
// `progress` (0-100) only exists while downloading.
export type ModelState = { status: 'available' | 'downloaded' } | { status: 'downloading'; progress: number }

export type Model = Omit<ModelInfo, 'support'> & {
  // Always present here: a trained model without its own support block inherited its base model's.
  support: ModelSupport
  supportInherited?: boolean
  // The model this one was trained from, when that model is in the list.
  base?: { id: string; name: string }
} & ModelState & { hasFolder: boolean }

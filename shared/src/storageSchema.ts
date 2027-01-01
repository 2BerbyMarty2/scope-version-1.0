import { z } from 'zod'
import { projectBundleSchema } from './projectBundleSchema.ts'

// Workspace storage breakdown, relocation and portable project archives (Plan 19.3 / 17.5).

export const PORTABLE_ARCHIVE_VERSION = 1

export interface ProjectStorageUsage {
  id: string
  name: string
  datasetCount: number
  datasetsBytes: number
  exportsBytes: number
  processedBytes: number
  runsBytes: number
  totalBytes: number
}

export interface StorageUsageSummary {
  workspaceRoot: string
  workspaceFrom: 'default' | 'saved' | 'environment'
  freeBytes: number
  databaseBytes: number
  runsBytes: number
  totalWorkspaceBytes: number
  projects: ProjectStorageUsage[]
}

export interface MoveWorkspaceReply {
  cancelled?: boolean
  path?: string
  previousPath?: string
  copiedFiles?: number
}

export const portableDatasetMetaSchema = z.object({
  id: z.string().min(1).max(160),
  name: z.string().min(1).max(80),
  sourceKind: z.enum(['local', 'kaggle', 'derived']),
  sourceRef: z.string().nullable(),
  sourceVersion: z.string().nullable(),
  license: z.string().nullable(),
  sourceUrl: z.string().nullable(),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  fileCount: z.number().int().nonnegative(),
  imageCount: z.number().int().nonnegative(),
  totalBytes: z.number().int().nonnegative(),
  createdAt: z.string().max(40),
  parentDatasetId: z.string().nullable().default(null),
  recipeId: z.string().nullable().default(null),
  recipeName: z.string().nullable().default(null),
  recipeRevision: z.number().int().positive().nullable().default(null),
})

export const portableFileEntrySchema = z.object({
  datasetId: z.string().min(1).max(160),
  relPath: z.string().min(1).max(1024),
  kind: z.enum(['image', 'other']),
  size: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})

export const portableArchiveManifestSchema = z.object({
  archiveVersion: z.literal(PORTABLE_ARCHIVE_VERSION),
  exportedAt: z.string().max(40),
  bundle: projectBundleSchema,
  datasets: z.array(portableDatasetMetaSchema).max(1000),
  files: z.array(portableFileEntrySchema).max(200_000),
  linkedDirectoriesOmitted: z.array(z.string().max(200)).max(200),
})
export type PortableArchiveManifest = z.infer<typeof portableArchiveManifestSchema>

export interface PortableExportReply {
  archiveId: string
  downloadName: string
  totalBytes: number
  datasetCount: number
  fileCount: number
  linkedDirectoriesOmitted: string[]
}

export interface PortableRestoreReply {
  projectId: string
  projectName: string
  datasetsRestored: number
  filesRestored: number
  linkedDirectoriesOmitted: string[]
}

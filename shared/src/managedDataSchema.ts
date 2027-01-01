import { z } from 'zod'

// Managed project datasets, local folder imports, validated YOLO label imports (Plan 17.2)
// and Kaggle dataset browsing/downloads (Plan 17.4).

export const datasetSourceKindSchema = z.enum(['local', 'kaggle', 'derived'])
export type DatasetSourceKind = z.infer<typeof datasetSourceKindSchema>

export const importJobStateSchema = z.enum(['running', 'cancelling', 'completed', 'cancelled', 'failed'])
export type ImportJobState = z.infer<typeof importJobStateSchema>

export interface ManagedDataset {
  id: string
  projectId: string
  name: string
  sourceKind: DatasetSourceKind
  // Informational only: folder basename or Kaggle "owner/slug".
  sourceRef: string | null
  sourceVersion: string | null
  license: string | null
  sourceUrl: string | null
  fingerprint: string
  fileCount: number
  imageCount: number
  otherFileCount: number
  totalBytes: number
  status: 'ready'
  createdAt: string
  // Computed live from image_annotations:
  reviewedCount: number
  emptyCount: number
  boxCount: number
  // Other datasets in the same project that share this exact content fingerprint.
  duplicateOfIds: string[]
  // Count of inert .txt files that may hold YOLO labels for optional import.
  labelFileCount: number
  // Provenance for derived processed datasets (Plan 19.2 / 18.3): prevents double-processing in Output.
  parentDatasetId: string | null
  recipeId: string | null
  recipeName: string | null
  recipeRevision: number | null
}

export interface ManagedDatasetFile {
  id: string
  datasetId: string
  projectId: string
  relPath: string
  kind: 'image' | 'other'
  size: number
  sha256: string
  reviewed: boolean
  boxCount: number
  duplicateGroupSize: number
}

export interface ImportJob {
  id: string
  projectId: string
  datasetId: string
  kind: DatasetSourceKind
  name: string
  sourceRef: string
  sourceVersion: string | null
  state: ImportJobState
  phase: string | null
  done: number
  total: number
  error: string | null
  startedAt: string
  finishedAt: string | null
}

// Local folder pre-import scan reply (Plan 17.2).
export interface LocalImportScan {
  token: string
  suggestedName: string
  folderName: string
  images: number
  otherFiles: number
  bytes: number
  freeBytes: number
  folders: number
  excluded: number
  excludedExamples: { name: string; reason: string }[]
  unsupportedExtensions: { ext: string; count: number }[]
  labelCandidates: number
}

export const startLocalImportRequest = z.object({
  token: z.string().min(1).max(160),
  name: z.string().trim().min(1).max(80),
})
export type StartLocalImportRequest = z.infer<typeof startLocalImportRequest>

// Validated YOLO detection label import (Plan 17.2).
export interface YoloLabelPreview {
  datasetId: string
  matchedImages: number
  alreadyReviewedMatches: number
  emptyLabelFiles: number
  totalBoxes: number
  unmatchedLabelFiles: string[]
  invalidFiles: { path: string; reason: string }[]
  discoveredClasses: { index: number; suggestedName: string; boxCount: number; imageCount: number }[]
  existingClasses: { id: string; name: string; color: string }[]
}

export const applyYoloLabelsRequest = z.object({
  // Mapping from YOLO class index (as string key) to either an existing class ID or a new class name.
  classMap: z.record(
    z.string().regex(/^\d+$/),
    z.discriminatedUnion('mode', [
      z.object({ mode: z.literal('existing'), classId: z.string().min(1).max(160) }),
      z.object({ mode: z.literal('new'), name: z.string().trim().min(1).max(60) }),
      z.object({ mode: z.literal('skip') }),
    ]),
  ),
  overwriteReviewed: z.boolean().default(false),
  markEmptyAsReviewed: z.boolean().default(false),
})
export type ApplyYoloLabelsRequest = z.infer<typeof applyYoloLabelsRequest>

export interface ApplyYoloLabelsReply {
  appliedImages: number
  skippedReviewed: number
  boxesAdded: number
  classesCreated: number
}

// Kaggle browsing & download contracts (Plan 17.4).
// Credentials stay strictly server-side and never appear in any schema below.
export interface KaggleConnectionStatus {
  configured: boolean
  source: 'env' | 'file' | 'none'
  hint: string
  verified?: boolean
  reachable?: boolean
  message?: string
}

export const kaggleSortSchema = z.enum(['hottest', 'votes', 'updated', 'active', 'published'])
export type KaggleSort = z.infer<typeof kaggleSortSchema>

export const kaggleLicenseSchema = z.enum(['all', 'cc', 'gpl', 'odb', 'other'])
export type KaggleLicenseFilter = z.infer<typeof kaggleLicenseSchema>

export const kaggleSearchQuerySchema = z.object({
  search: z.string().max(200).default(''),
  page: z.coerce.number().int().min(1).max(200).default(1),
  sortBy: kaggleSortSchema.default('hottest'),
  license: kaggleLicenseSchema.default('all'),
  maxSizeMb: z.coerce.number().int().min(0).max(1_000_000).default(0),
})
export type KaggleSearchQuery = z.infer<typeof kaggleSearchQuerySchema>

export interface KaggleDatasetSummary {
  ref: string // "owner/slug"
  owner: string
  slug: string
  title: string
  subtitle: string
  version: number
  totalBytes: number
  licenseName: string
  url: string
  lastUpdated: string | null
  usabilityRating: number | null
  downloadCount: number | null
}

export interface KaggleSearchReply {
  datasets: KaggleDatasetSummary[]
  page: number
  hasMore: boolean
}

export interface KaggleDatasetFile {
  name: string
  totalBytes: number
  supportedImage: boolean
}

export interface KaggleDatasetDetail extends KaggleDatasetSummary {
  description: string
  files: KaggleDatasetFile[]
  fileCount: number
  supportedImageCount: number
  hasSupportedImages: boolean
  estimatedArchiveBytes: number
  estimatedRequiredBytes: number
  freeBytes: number
}

export const startKaggleImportRequest = z.object({
  owner: z.string().regex(/^[A-Za-z0-9._-]{1,100}$/),
  slug: z.string().regex(/^[A-Za-z0-9._-]{1,120}$/),
  version: z.number().int().positive(),
  name: z.string().trim().min(1).max(80),
  license: z.string().max(120).optional(),
  url: z.string().max(500).optional(),
  expectedBytes: z.number().int().nonnegative().optional(),
})
export type StartKaggleImportRequest = z.infer<typeof startKaggleImportRequest>

export const migrateLinkedDirectoryRequest = z.object({
  directoryId: z.string().min(1).max(160),
  name: z.string().trim().min(1).max(80),
  removeLink: z.boolean().default(false),
})
export type MigrateLinkedDirectoryRequest = z.infer<typeof migrateLinkedDirectoryRequest>

export const deriveDatasetRequest = z.object({
  sourceDatasetId: z.string().min(1).max(160),
  recipeId: z.string().min(1).max(160),
  recipeRevision: z.number().int().positive(),
  name: z.string().trim().min(1).max(80),
})
export type DeriveDatasetRequest = z.infer<typeof deriveDatasetRequest>

export const renameDatasetRequest = z.object({
  name: z.string().trim().min(1).max(80),
})
export type RenameDatasetRequest = z.infer<typeof renameDatasetRequest>

export const renameDatasetFileRequest = z.object({
  newName: z.string().trim().min(1).max(200),
})
export type RenameDatasetFileRequest = z.infer<typeof renameDatasetFileRequest>

export const deleteDatasetFilesRequest = z.object({
  fileIds: z.array(z.string().min(1).max(160)).min(1).max(5000),
})
export type DeleteDatasetFilesRequest = z.infer<typeof deleteDatasetFilesRequest>

export interface DeleteDatasetFilesReply {
  deleted: number
  dataset: ManagedDataset
}

export const batchRenameFilesRequest = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('subfolder'),
    fileIds: z.array(z.string().min(1).max(160)).min(1).max(5000),
    // Empty string moves files back to the dataset root.
    subfolder: z.string().trim().max(120),
  }),
  z.object({
    mode: z.literal('prefix_seq'),
    fileIds: z.array(z.string().min(1).max(160)).min(1).max(5000),
    prefix: z.string().trim().min(1).max(60),
    startAt: z.number().int().min(0).max(999_999).default(1),
    padWidth: z.number().int().min(1).max(6).default(3),
  }),
])
export type BatchRenameFilesRequest = z.infer<typeof batchRenameFilesRequest>

export interface BatchRenameFilesReply {
  renamed: number
  files: ManagedDatasetFile[]
}

export const transferDatasetFilesRequest = z.object({
  mode: z.enum(['move', 'copy']),
  fileIds: z.array(z.string().min(1).max(160)).min(1).max(5000),
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('existing'), datasetId: z.string().min(1).max(160) }),
    z.object({ kind: z.literal('new'), name: z.string().trim().min(1).max(80) }),
  ]),
  includeAnnotations: z.boolean().default(true),
  skipDuplicates: z.boolean().default(true),
})
export type TransferDatasetFilesRequest = z.infer<typeof transferDatasetFilesRequest>

export interface TransferDatasetFilesReply {
  transferred: number
  skippedDuplicates: number
  targetDataset: ManagedDataset
  sourceDataset: ManagedDataset
}

export const mergeDatasetsRequest = z.object({
  sourceDatasetIds: z.array(z.string().min(1).max(160)).min(2).max(50),
  name: z.string().trim().min(1).max(80),
  skipDuplicates: z.boolean().default(true),
})
export type MergeDatasetsRequest = z.infer<typeof mergeDatasetsRequest>

export interface MergeDatasetsReply {
  dataset: ManagedDataset
  mergedFiles: number
  skippedDuplicates: number
}

// Helper to identify managed dataset sources across annotation, summary, preview, predict and export routes.
export const MANAGED_DIR_PREFIX = 'dataset:'
export const MANAGED_PATH_PREFIX = 'managed://'

export function managedDirectoryId(datasetId: string): string {
  return `${MANAGED_DIR_PREFIX}${datasetId}`
}

export function managedDirectoryPath(datasetId: string): string {
  return `${MANAGED_PATH_PREFIX}${datasetId}`
}

export function parseManagedDatasetId(directoryId: string): string | null {
  return directoryId.startsWith(MANAGED_DIR_PREFIX) ? directoryId.slice(MANAGED_DIR_PREFIX.length) || null : null
}

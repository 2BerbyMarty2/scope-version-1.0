import { z } from 'zod'

// A model is downloaded once its folder holds one of these.
export const WEIGHT_EXTENSIONS = ['.pt', '.pth', '.onnx', '.safetensors', '.ckpt', '.weights']
export const hasWeights = (files: { name: string }[]) =>
  files.some((f) => WEIGHT_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext)))

// Downloading, importing, renaming and removing model files: /api/models.
export const modelId = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,79}$/)

// In a catalog file. The server only ever fetches what is written there.
export const downloadSource = z.object({
  url: z.string().url().startsWith('https://github.com/ultralytics/assets/releases/download/').endsWith('.pt'),
  bytes: z.number().int().positive(),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
})

export type DownloadSource = z.infer<typeof downloadSource>

export type DownloadState = 'queued' | 'downloading' | 'verifying' | 'complete' | 'cancelled' | 'failed'

export interface Download {
  modelId: string
  state: DownloadState
  received: number
  total: number
  // Why it failed.
  error: string | null
}

// GET /api/models/downloads returns Download[] (this server session only).
// POST /api/models/downloads {modelId} starts or queues one; DELETE /api/models/downloads/<id> cancels.
export const downloadRequest = z.object({ modelId })

// POST /api/models/import/choose opens the file picker: {file: {token, name, bytes} | null}.
export interface ChosenFile {
  token: string
  name: string
  bytes: number
}

// POST /api/models/import: copies the chosen file into a new model folder, returns {id}.
export const importRequest = z.object({
  token: z.string().min(1).max(100),
  name: z.string().trim().min(1).max(60),
  // The catalog detection model it was trained from.
  basedOn: modelId,
  // Loading a .pt file can run code, so the user says they trust where it came from.
  trusted: z.literal(true),
})

// PATCH /api/models/<id> {name}: only for a model with its own model.json. The id never changes.
export const renameRequest = z.object({ name: z.string().trim().min(1).max(60) })

// GET /api/models/<id>/usage, shown before removing.
export interface ModelUsage {
  projects: { id: string; name: string }[]
  // Training runs that started from it, and whether one is running now.
  runs: number
  active: boolean
}

// DELETE /api/models/<id> moves models/<id>/ to the Trash.

import { z } from 'zod'

// Preprocessing every image of a folder. A grant is a folder confirmed in the system picker.
const folder = z.object({ directory: z.string().min(1).max(160), grant: z.string().min(1).max(160) })

export const folderRunRequest = z.object({
  project: z.string().min(1).max(160),
  source: folder,
  destination: folder,
  // PipelineStep[] as the editor holds it; the server checks it with parseSteps.
  steps: z.array(z.unknown()).min(1).max(50),
})

export type FolderRunRequest = z.infer<typeof folderRunRequest>

export interface FolderRunResult {
  // The new folder inside the destination.
  name: string
  path: string
  written: number
  failed: { name: string; reason: string }[]
}

export interface FolderRunProgress {
  done: number
  total: number
}

// What the Overview dashboard gets from GET /api/project-images/summary?project=ID.
export interface FolderSummary {
  directoryId: string
  // Null when the folder can't be counted: not remembered, or no longer there. Never shown as zero.
  images: number | null
  reviewed: number | null
  needsCheck: number | null
}

export interface ProjectSummary {
  classes: number
  // From the saved labels, whether or not their folders can be read now.
  labeledImages: number
  emptyImages: number
  boxes: number
  // One per directory assigned for reading.
  folders: FolderSummary[]
}

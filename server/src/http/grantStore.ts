import { randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { assignedPath } from '../folderGrants.ts'

// A restored grant came from a remembered folder or managed dataset. It is for reading only: saving needs the picker.
export interface FolderGrant {
  root: string
  path: string
  project?: string
  directory?: string
  restored?: boolean
  recursive?: boolean
}

const MAX_GRANTS = 128
const MAX_PICKED = 64

// Holds short-lived in-memory read grants, separate write-only destination grants, and recently picked paths.
export class FolderGrantStore {
  private readonly readGrants = new Map<string, FolderGrant>()
  private readonly destinationGrants = new Map<string, FolderGrant>()
  private readonly pickedPaths = new Set<string>()

  private put(map: Map<string, FolderGrant>, entry: FolderGrant): string {
    if (map.size >= MAX_GRANTS) map.delete(map.keys().next().value!)
    const id = randomUUID()
    map.set(id, entry)
    return id
  }

  addRead(entry: FolderGrant): string {
    return this.put(this.readGrants, entry)
  }

  addDestination(entry: FolderGrant): string {
    return this.put(this.destinationGrants, entry)
  }

  getRead(id: string): FolderGrant | undefined {
    return this.readGrants.get(id)
  }

  hasRead(id: string): boolean {
    return this.readGrants.has(id)
  }

  getDestination(id: string): FolderGrant | undefined {
    return this.destinationGrants.get(id)
  }

  revoke(id: string): void {
    this.readGrants.delete(id)
    this.destinationGrants.delete(id)
  }

  revokeForDirectory(projectId: string, directoryId: string): void {
    for (const [id, entry] of this.readGrants) {
      if (entry.project === projectId && entry.directory === directoryId) this.readGrants.delete(id)
    }
  }

  recordPicked(folderPath: string): void {
    try {
      if (this.pickedPaths.size >= MAX_PICKED) this.pickedPaths.delete(this.pickedPaths.values().next().value!)
      this.pickedPaths.add(realpathSync(folderPath))
    } catch {
      /* gone already: nothing to remember */
    }
  }

  hasPicked(root: string): boolean {
    return this.pickedPaths.has(root)
  }

  deletePickedRoot(root: string): void {
    this.pickedPaths.delete(root)
  }

  unpickAssigned(folderPath: string): void {
    try {
      this.pickedPaths.delete(assignedPath(folderPath))
    } catch {
      /* gone */
    }
  }
}

import { realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'

// Where an assigned path leads. Throws when there is nothing there.
export const assignedPath = (path: string) => realpathSync(path.replace(/^~(?=$|[/\\])/, homedir()))

// Whether a remembered folder may still be read without the picker: the saved root and the assigned
// path must both still lead there. A folder that was moved, or a link that was pointed elsewhere, needs
// the picker again.
export function stillLeadsThere({ path, root }: { path: string; root: string }): boolean {
  try {
    return realpathSync(root) === root && assignedPath(path) === root && statSync(root).isDirectory()
  } catch {
    return false
  }
}

import { realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import type { FolderSummary, ProjectSummary } from '../../client/src/data/summarySchema.ts'
import { ProjectError, type ProjectRepository } from './ProjectRepository.ts'

type Reviews = ReturnType<ProjectRepository['imageReviews']>
// The Python folder listing; its value has `total`, `reviewed` and `needsCheck`.
export type FolderListing = (root: string, reviews: Reviews) => Promise<unknown>

// What the Overview dashboard counts. Reads only: files that moved are not reconnected here.
export async function projectSummary(db: ProjectRepository, projectId: string, list: FolderListing): Promise<ProjectSummary> {
  const project = db.list().find((entry) => entry.id === projectId)
  if (!project) throw new ProjectError(404, 'This project no longer exists.')
  const counts = db.labelCounts(projectId)
  const folders: FolderSummary[] = []
  // One at a time, so a project with many folders doesn't start many programs together.
  for (const directory of project.directories) {
    if (directory.access === 'write') continue
    folders.push(await countFolder(db, projectId, directory.id, list))
  }
  return { ...counts, folders }
}

async function countFolder(db: ProjectRepository, projectId: string, directoryId: string, list: FolderListing): Promise<FolderSummary> {
  const unknown = { directoryId, images: null, reviewed: null, needsCheck: null }
  try {
    const saved = db.rememberedFolder(projectId, directoryId)
    if (!saved || !stillThere(saved)) return unknown
    const reviews = db.imageReviews({ projectId, directoryId, directoryPath: saved.path })
    const value = await list(saved.root, reviews) as Record<'total' | 'reviewed' | 'needsCheck', unknown> | null
    const { total, reviewed, needsCheck } = value ?? {}
    if (!isCount(total) || !isCount(reviewed) || !isCount(needsCheck)) return unknown
    return { directoryId, images: total, reviewed, needsCheck }
  } catch {
    // One unreadable folder must not hide the others.
    return unknown
  }
}

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0

// The same check as the `restore` operation in client/vite/project-images.ts: the saved root and the
// assigned path must both still lead there.
function stillThere({ path, root }: { path: string; root: string }) {
  try {
    const assigned = path.replace(/^~(?=$|[/\\])/, homedir())
    return realpathSync(root) === root && realpathSync(assigned) === root && statSync(root).isDirectory()
  } catch {
    return false
  }
}

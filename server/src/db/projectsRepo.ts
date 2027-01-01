import { randomUUID } from 'node:crypto'
import type { ImageIdentity } from '@scope/shared/annotationSchema'
import { graphSave, type SavedGraph } from '@scope/shared/graphSchema'
import { projectFields, type ProjectInput } from '@scope/shared/projectSchema'
import type { Project } from '@scope/shared/types'
import { seedProjects } from '../sampleProjects.ts'
import { type DbContext, ProjectError, validateProject } from './connection.ts'

export function listProjects(ctx: DbContext): Project[] {
  return ctx.db.prepare('SELECT record FROM projects ORDER BY rowid').all().map((row) => JSON.parse(String(row.record)))
}

export function createProject(ctx: DbContext, input: unknown): Project {
  const parsed = projectFields.safeParse(input)
  if (!parsed.success) throw new ProjectError(400, 'Check the project name, metadata and directory assignments.')
  return ctx.transaction(() => ctx.writeProject(validateProject({ ...parsed.data, id: randomUUID(), createdAt: new Date().toISOString() })))
}

export function updateProject(ctx: DbContext, id: string, changes: unknown): Project {
  const parsed = projectFields.partial().strict().safeParse(changes)
  if (!parsed.success) throw new ProjectError(400, 'Check the project changes before saving.')
  return ctx.transaction(() => {
    const row = ctx.db.prepare('SELECT record FROM projects WHERE id = ?').get(id)
    if (!row) throw new ProjectError(404, 'This project no longer exists.')
    const current: Project = JSON.parse(String(row.record))
    const patch: Partial<ProjectInput> = parsed.data
    return ctx.writeProject(validateProject({ ...current, ...patch }))
  })
}

export function removeProject(ctx: DbContext, id: string): void {
  const result = ctx.db.prepare('DELETE FROM projects WHERE id = ?').run(id)
  if (result.changes === 0) throw new ProjectError(404, 'This project no longer exists.')
}

// `root` is where the picker said the assigned path leads.
export function rememberFolder(ctx: DbContext, identity: Omit<ImageIdentity, 'name'>, root: string): void {
  ctx.transaction(() => {
    ctx.verifyImageDirectory(identity)
    ctx.db.prepare('INSERT OR REPLACE INTO folder_grants (project_id, directory_id, directory_path, root) VALUES (?, ?, ?, ?)')
      .run(identity.projectId, identity.directoryId, identity.directoryPath, root)
  })
}

// Only while the folder is still assigned for reading under the same path.
export function rememberedFolder(ctx: DbContext, projectId: string, directoryId: string): { path: string; root: string } | undefined {
  const row = ctx.db.prepare('SELECT directory_path, root FROM folder_grants WHERE project_id = ? AND directory_id = ?')
    .get(projectId, directoryId)
  if (!row) return
  const identity = { projectId, directoryId, directoryPath: String(row.directory_path) }
  ctx.verifyImageDirectory(identity)
  return { path: identity.directoryPath, root: String(row.root) }
}

export function rememberedFolders(ctx: DbContext, projectId: string): string[] {
  return ctx.db.prepare('SELECT directory_id FROM folder_grants WHERE project_id = ?').all(projectId)
    .map((row) => String(row.directory_id))
}

export function getGraph(ctx: DbContext, projectId: string): SavedGraph {
  const row = ctx.db.prepare('SELECT revision, content FROM graphs WHERE project_id = ?').get(projectId)
  return row ? { revision: Number(row.revision), content: JSON.parse(String(row.content)) } : { revision: 0, content: null }
}

export function saveGraph(ctx: DbContext, projectId: string, input: unknown): { revision: number } {
  const parsed = graphSave.safeParse(input)
  if (!parsed.success) throw new ProjectError(400, 'This graph could not be saved. Check flow names and size.')
  return ctx.transaction(() => {
    if (!ctx.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new ProjectError(404, 'This project no longer exists.')
    if (getGraph(ctx, projectId).revision !== parsed.data.revision) {
      throw new ProjectError(409, 'This graph was changed somewhere else. Reload it before editing.')
    }
    const revision = parsed.data.revision + 1
    ctx.db.prepare('INSERT OR REPLACE INTO graphs (project_id, revision, content) VALUES (?, ?, ?)')
      .run(projectId, revision, JSON.stringify(parsed.data.content))
    return { revision }
  })
}

export function importBrowserProjects(ctx: DbContext, input: unknown): { imported: number; skipped: string[] } {
  if (!Array.isArray(input) || input.length > 500) throw new ProjectError(400, 'Invalid browser project list.')
  const records = input.map(validateProject)
  return ctx.transaction(() => {
    let imported = 0
    const skipped: string[] = []
    const samples = new Map(seedProjects.map((sample) => [sample.id, JSON.stringify(validateProject(sample))]))
    const lookup = ctx.db.prepare('SELECT id, record FROM projects WHERE id = ? OR name_key = ?')
    for (const project of records) {
      const conflicts = lookup.all(project.id, project.name.toLowerCase())
      const replaceSample = conflicts.length === 1 && conflicts[0].id === project.id &&
        conflicts[0].record === samples.get(project.id) && conflicts[0].record !== JSON.stringify(project)
      if (conflicts.length && !replaceSample) {
        skipped.push(project.name)
        continue
      }
      ctx.writeProject(project)
      imported++
    }
    return { imported, skipped }
  })
}

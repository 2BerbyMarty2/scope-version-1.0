import { mkdirSync, statSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type { ImageIdentity } from '@scope/shared/annotationSchema'
import { managedDirectoryPath, parseManagedDatasetId } from '@scope/shared/managedDataSchema'
import { projectRecord } from '@scope/shared/projectSchema'
import type { Project } from '@scope/shared/types'

export const SCHEMA_VERSION = 11

export class ProjectError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function validateProject(project: unknown): Project {
  const result = projectRecord.safeParse(project)
  if (!result.success) throw new ProjectError(400, 'Check the project name, metadata and directory assignments.')
  const { defaultImageDirectoryId, workflow, outputDefaults, ...fields } = result.data
  if (fields.directories.some((entry, index) => fields.directories.findIndex((d) => d.id === entry.id) !== index)) {
    throw new ProjectError(400, 'Each directory assignment needs a distinct ID.')
  }
  const clean: Project = { ...fields }
  if (
    defaultImageDirectoryId &&
    (parseManagedDatasetId(defaultImageDirectoryId) !== null ||
      fields.directories.some((d) => d.id === defaultImageDirectoryId && d.access !== 'write'))
  ) {
    clean.defaultImageDirectoryId = defaultImageDirectoryId
  }
  if (workflow) clean.workflow = workflow
  if (outputDefaults) clean.outputDefaults = outputDefaults
  return clean
}

export class DbContext {
  readonly db: DatabaseSync

  constructor(db: DatabaseSync) {
    this.db = db
  }

  transaction<T>(callback: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = callback()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  forgetFolder(projectId: string, directoryId: string) {
    this.db.prepare('DELETE FROM folder_grants WHERE project_id = ? AND directory_id = ?').run(projectId, directoryId)
  }

  writeProject(project: Project): Project {
    const key = project.name.toLowerCase()
    const other = this.db.prepare('SELECT id FROM projects WHERE name_key = ?').get(key)
    if (other && other.id !== project.id) throw new ProjectError(409, 'A project with this name already exists.')
    this.db.prepare(`INSERT INTO projects (id, name_key, record) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name_key = excluded.name_key, record = excluded.record`)
      .run(project.id, key, JSON.stringify(project))
    // Unassigning a folder, changing its path or taking away reading also forgets it. There is no
    // table yet while an old database is being filled.
    if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'folder_grants'").get()) {
      for (const row of this.db.prepare('SELECT directory_id, directory_path FROM folder_grants WHERE project_id = ?').all(project.id)) {
        if (!project.directories.some((d) => d.id === row.directory_id && d.path === row.directory_path && d.access !== 'write')) {
          this.forgetFolder(project.id, String(row.directory_id))
        }
      }
    }
    return project
  }

  verifyImageDirectory(identity: Omit<ImageIdentity, 'name'>): Project {
    const row = this.db.prepare('SELECT record FROM projects WHERE id = ?').get(identity.projectId)
    const project: Project | undefined = row && JSON.parse(String(row.record))
    if (!project) throw new ProjectError(404, 'This project no longer exists.')
    const managedId = parseManagedDatasetId(identity.directoryId)
    if (managedId && identity.directoryPath === managedDirectoryPath(managedId)) {
      const owned = this.db.prepare("SELECT 1 FROM datasets WHERE id = ? AND project_id = ? AND status = 'ready'")
        .get(managedId, identity.projectId)
      if (owned) return project
      throw new ProjectError(403, 'This dataset does not belong to this project.')
    }
    if (!project.directories.some((directory) => directory.id === identity.directoryId &&
      directory.path === identity.directoryPath && directory.access !== 'write')) {
      throw new ProjectError(403, 'This folder is no longer assigned for reading in the project.')
    }
    return project
  }
}

export function openSqliteFile(file: string, create: boolean): { db: DatabaseSync; gone: () => Error } {
  const gone = () => new ProjectError(503, 'The project database is missing. Open the app to choose what to do.')
  if (!create && !statSync(file, { throwIfNoEntry: false })?.size) throw gone()
  if (create) mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  return { db: new DatabaseSync(file), gone }
}

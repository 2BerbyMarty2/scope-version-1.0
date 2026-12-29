import { randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import {
  WORKSPACE_VERSION, workspaceManifest, type WorkspaceCandidate, type WorkspaceProblem,
} from '@scope/shared/workspaceSchema'
import { type Config, DATABASE_NAME, defaultWorkspace, readSelection, withWorkspace } from './config.ts'
import { ProjectRepository, SCHEMA_VERSION } from './ProjectRepository.ts'

// Which folder holds the database, and whether it is the one expected. Nothing here answers HTTP, and
// no message holds a path: an agent app can see them.

export type Opened = { state: 'ready'; id: string } | { state: WorkspaceProblem; message: string }

export class WorkspaceError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export type Inspection =
  | { kind: 'absent' | 'empty' | 'unreadable' }
  | { kind: 'database'; version: number; id: string | null; projects: number }

// Only reads.
export function inspectDatabase(file: string): Inspection {
  let size: number
  try {
    const stat = statSync(file)
    if (!stat.isFile()) return { kind: 'unreadable' }
    size = stat.size
  } catch (error) {
    return { kind: (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'absent' : 'unreadable' }
  }
  if (size === 0) return { kind: 'empty' }
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(file)
    db.exec('PRAGMA busy_timeout = 3000')
    const version = Number(db.prepare('PRAGMA user_version').get()?.user_version)
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => String(row.name)))
    if (version === 0 && tables.size === 0) return { kind: 'empty' }
    if (version < 1 || !tables.has('projects')) return { kind: 'unreadable' }
    const id = tables.has('workspace') ? db.prepare('SELECT id FROM workspace').get()?.id : undefined
    const projects = Number(db.prepare('SELECT count(*) AS n FROM projects').get()?.n)
    return { kind: 'database', version, id: typeof id === 'string' ? id : null, projects }
  } catch {
    return { kind: 'unreadable' }
  } finally {
    db?.close()
  }
}

type Manifest = { workspaceId: string } | 'none' | 'damaged' | 'newer'

function readManifest(folder: string): Manifest {
  let text: string
  try {
    text = readFileSync(path.join(folder, 'workspace.json'), 'utf8')
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'none' : 'damaged'
  }
  try {
    const value = JSON.parse(text)
    if (value?.kind === 'scope-workspace' && value.schemaVersion > WORKSPACE_VERSION) return 'newer'
    return workspaceManifest.parse(value)
  } catch {
    return 'damaged'
  }
}

// Written through a temporary file, so there is never half a file.
function writeJson(file: string, value: unknown) {
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    writeFileSync(temporary, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 })
    renameSync(temporary, file)
  } finally {
    rmSync(temporary, { force: true })
  }
}

function writeManifest(folder: string, workspaceId: string) {
  const current = readManifest(folder)
  if (typeof current !== 'string' && current.workspaceId === workspaceId) return
  writeJson(path.join(folder, 'workspace.json'),
    { kind: 'scope-workspace', schemaVersion: WORKSPACE_VERSION, workspaceId, createdAt: new Date().toISOString() })
}

const isInside = (folder: string, file: string) => {
  const relative = path.relative(folder, file)
  return relative === '' || (relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative))
}

function writeSelection(config: Config, folder: string, workspaceId: string) {
  if (config.workspaceFrom === 'environment') return
  const saved = isInside(config.root, folder) ? path.relative(config.root, folder).split(path.sep).join('/') || '.' : folder
  const current = readSelection(config.root)
  if (typeof current !== 'string' && current.workspaceId === workspaceId && current.path === folder) return
  writeJson(config.selectionFile, { schemaVersion: WORKSPACE_VERSION, workspaceId, path: saved })
}

// Signs that a database was here before. `demo/` is not one.
function hasTraces(folder: string, database: string) {
  if (['workspace.json', 'runs', 'projects', 'agent.json'].some((name) => existsSync(path.join(folder, name)))) return true
  if (existsSync(`${database}-journal`) || existsSync(`${database}-wal`)) return true
  const name = path.basename(database)
  try {
    return readdirSync(path.dirname(database)).some((entry) => entry.startsWith(`${name}.v`) && entry.endsWith('.bak'))
  } catch {
    return false
  }
}

export function defaultFree(root: string) {
  const folder = defaultWorkspace(root)
  const database = path.join(folder, DATABASE_NAME)
  return !existsSync(database) && !hasTraces(folder, database)
}

// The ID the person's workspace should have, when anything still says.
export function expectedId(config: Config): string | null {
  const manifest = readManifest(config.workspaceRoot)
  if (typeof manifest !== 'string') return manifest.workspaceId
  const selection = config.workspaceFrom === 'environment' ? 'none' : readSelection(config.root)
  return typeof selection === 'string' ? null : selection.workspaceId
}

const MESSAGES = {
  missing: 'The workspace or its database is not where it was.',
  mismatched: 'The database belongs to a different workspace than this folder or this installation expects.',
  unreadable: 'The database can\'t be read. It may be damaged, or not be a S.C.O.P.E. database.',
  newer: 'This workspace was made by a newer version of S.C.O.P.E.',
}
const problem = (state: WorkspaceProblem): Opened => ({ state, message: MESSAGES[state] })

// Decides what is there, and creates or upgrades it only when that is safe.
export function openWorkspace(config: Config): Opened {
  const selection = config.workspaceFrom === 'environment' ? 'none' : readSelection(config.root)
  // Never the default instead: the person may have chosen another folder.
  if (selection === 'damaged') return problem('missing')
  const manifest = readManifest(config.workspaceRoot)
  if (manifest === 'newer') return problem('newer')
  const manifestId = typeof manifest === 'string' ? null : manifest.workspaceId
  const found = inspectDatabase(config.database)
  if (found.kind === 'unreadable') return problem('unreadable')
  let id: string
  if (found.kind === 'database') {
    if (found.version > SCHEMA_VERSION) return problem('newer')
    if (found.version >= 9 && !found.id) return problem('unreadable')
    const known = new Set([found.id, manifestId, selection === 'none' ? null : selection.workspaceId].filter(Boolean))
    if (known.size > 1) return problem('mismatched')
    id = [...known][0] ?? randomUUID()
  } else {
    if (selection !== 'none' || hasTraces(config.workspaceRoot, config.database)) return problem('missing')
    id = randomUUID()
  }
  try {
    const repository = new ProjectRepository(config.database, { create: found.kind !== 'database', workspaceId: id })
    try {
      id = repository.workspaceId()
    } finally {
      repository.close()
    }
  } catch (error) {
    console.error('The project database could not be opened', error)
    return problem('unreadable')
  }
  try {
    mkdirSync(config.workspaceRoot, { recursive: true, mode: 0o700 })
    writeManifest(config.workspaceRoot, id)
    writeSelection(config, config.workspaceRoot, id)
  } catch (error) {
    // Written again at the next start.
    console.warn('The workspace could not be remembered', error)
  }
  return { state: 'ready', id }
}

// The real path, or the nearest folder that exists with the rest added.
function realish(file: string): string {
  try {
    return realpathSync(file)
  } catch {
    const parent = path.dirname(file)
    return parent === file ? file : path.join(realish(parent), path.basename(file))
  }
}

// Inside the app's own folder only data/ will do: the rest is served or is the program.
export function allowedPlace(config: Config, folder: string) {
  const root = realish(config.root)
  const target = realish(folder)
  return !isInside(root, target) || isInside(path.join(root, 'data'), target)
}

const refusePlace = (config: Config, folder: string) => {
  if (!allowedPlace(config, folder)) {
    throw new WorkspaceError(409, 'A workspace can\'t be inside the S.C.O.P.E. app folder, except under its data folder.')
  }
}

type Examined = Omit<WorkspaceCandidate, 'token' | 'kind' | 'path'> & { id: string | null }

export function examineLocate(config: Config, picked: string): Examined & { folder: string } {
  const folder = [picked, path.join(picked, '.scope'), path.join(picked, 'data', '.scope')]
    .find((entry) => existsSync(path.join(entry, DATABASE_NAME)))
  if (!folder) throw new WorkspaceError(404, `That folder has no workspace (no ${DATABASE_NAME}).`)
  refusePlace(config, folder)
  const found = inspectDatabase(path.join(folder, DATABASE_NAME))
  const manifest = readManifest(folder)
  if (found.kind !== 'database') throw new WorkspaceError(422, MESSAGES.unreadable)
  if (manifest === 'newer' || found.version > SCHEMA_VERSION) throw new WorkspaceError(409, MESSAGES.newer)
  const manifestId = typeof manifest === 'string' ? null : manifest.workspaceId
  if (found.id && manifestId && found.id !== manifestId) throw new WorkspaceError(409, MESSAGES.mismatched)
  const id = found.id ?? manifestId
  const expected = expectedId(config)
  return {
    folder, id, projects: found.projects, upgrades: found.version < SCHEMA_VERSION, target: 'here',
    same: id && expected ? id === expected : null,
  }
}

// Changes nothing but which workspace is remembered. The caller opens it.
export function applyLocate(config: Config, picked: string): Config {
  const examined = examineLocate(config, picked)
  writeSelection(config, examined.folder, examined.id ?? expectedId(config) ?? randomUUID())
  return withWorkspace(config, examined.folder)
}

export function examineRestore(config: Config, file: string): Examined {
  const found = inspectDatabase(file)
  if (found.kind !== 'database') throw new WorkspaceError(422, 'That file is not a S.C.O.P.E. database backup.')
  if (found.version > SCHEMA_VERSION) throw new WorkspaceError(409, MESSAGES.newer)
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(file, { readOnly: true })
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw new Error('quick_check failed')
  } catch {
    throw new WorkspaceError(422, 'That backup is damaged.')
  } finally {
    db?.close()
  }
  const expected = expectedId(config)
  const here = config.workspaceFrom === 'environment' || !found.id || !expected || found.id === expected
  return {
    id: found.id, projects: found.projects, upgrades: found.version < SCHEMA_VERSION, target: here ? 'here' : 'new',
    same: found.id && expected ? found.id === expected : null,
  }
}

// Copies the backup into `folder` (the current workspace, or a new one). A database already there is
// renamed and kept; nothing is deleted or overwritten.
export function applyRestore(config: Config, file: string, folder: string): Config {
  const { id: backupId } = examineRestore(config, file)
  const here = folder === config.workspaceRoot
  const next = here ? config : withWorkspace(config, folder)
  const id = backupId ?? (here ? expectedId(config) : null) ?? randomUUID()
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  mkdirSync(path.dirname(next.database), { recursive: true, mode: 0o700 })
  const temporary = path.join(path.dirname(next.database), `.restore-${randomUUID()}.sqlite`)
  const kept = `${next.database}.replaced-${new Date().toISOString().replace(/[:.]/g, '-')}.bak`
  const moved: [string, string][] = []
  let placed = false
  // Put back if anything after it fails, so the old database still matches what is remembered.
  let selection: Buffer | undefined
  try {
    selection = readFileSync(config.selectionFile)
  } catch {
    // None yet.
  }
  try {
    const source = new DatabaseSync(file, { readOnly: true })
    try {
      source.prepare('VACUUM INTO ?').run(temporary)
    } finally {
      source.close()
    }
    chmodSync(temporary, 0o600)
    for (const suffix of ['', '-journal', '-wal', '-shm']) {
      if (!existsSync(next.database + suffix)) continue
      renameSync(next.database + suffix, kept + suffix)
      moved.push([kept + suffix, next.database + suffix])
    }
    renameSync(temporary, next.database)
    placed = true
    writeSelection(next, folder, id)
    writeManifest(folder, id)
  } catch (error) {
    if (placed) rmSync(next.database, { force: true })
    for (const [from, to] of moved) renameSync(from, to)
    if (next.workspaceFrom !== 'environment') {
      if (selection) writeFileSync(config.selectionFile, selection)
      else rmSync(config.selectionFile, { force: true })
    }
    console.error('The backup could not be restored', error)
    throw new WorkspaceError(500, 'The backup could not be restored. Nothing was replaced.')
  } finally {
    rmSync(temporary, { force: true })
  }
  return next
}

// A new workspace with the sample projects, in a folder that holds none.
export function createWorkspace(config: Config, folder: string): Config {
  refusePlace(config, folder)
  const next = withWorkspace(config, folder)
  if (existsSync(next.database)) throw new WorkspaceError(409, 'That folder already holds a database.')
  const id = randomUUID()
  try {
    new ProjectRepository(next.database, { workspaceId: id }).close()
    writeManifest(folder, id)
    writeSelection(next, folder, id)
  } catch (error) {
    rmSync(next.database, { force: true })
    rmSync(path.join(folder, 'workspace.json'), { force: true })
    console.error('A workspace could not be created', error)
    throw new WorkspaceError(500, 'The workspace could not be created there.')
  }
  return next
}

// Makes scope-workspace/ inside the folder the person picked.
export function makeWorkspaceFolder(config: Config, parent: string) {
  const folder = path.join(parent, 'scope-workspace')
  refusePlace(config, folder)
  try {
    mkdirSync(folder, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new WorkspaceError(409, 'That folder already has a "scope-workspace" folder.')
    }
    throw new WorkspaceError(403, 'A workspace could not be made in that folder.')
  }
  return folder
}

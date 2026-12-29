import { readFileSync } from 'node:fs'
import path from 'node:path'
import { workspaceSelection } from '@scope/shared/workspaceSchema'

// Where the server reads and writes. Everything hangs off one root (SCOPE_ROOT, else this repository), so
// pointing it somewhere else leaves the repository's own models and database alone.
export interface Config {
  root: string
  database: string
  modelsDir: string
  // The built app, served when it is there.
  distDir: string
  port: number
  // The folder that holds the database's files: runs, the agent key and, later, project data.
  workspaceRoot: string
  workspaceFrom: 'default' | 'saved' | 'environment'
  // Remembers the chosen workspace. Never read or written when SCOPE_PROJECT_DB decides.
  selectionFile: string
}

export const DEFAULT_PORT = 5174

export const DATABASE_NAME = 'projects.sqlite'

export function defaultWorkspace(root: string) {
  return path.join(root, 'data', '.scope')
}

export type Selection = { workspaceId: string; path: string } | 'none' | 'damaged'

// The saved choice, with its path made full. Only reads.
export function readSelection(root: string): Selection {
  let text: string
  try {
    text = readFileSync(path.join(root, '.scope-workspace.json'), 'utf8')
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? 'none' : 'damaged'
  }
  try {
    const saved = workspaceSelection.parse(JSON.parse(text))
    return { workspaceId: saved.workspaceId, path: path.resolve(root, saved.path) }
  } catch {
    return 'damaged'
  }
}

export function withWorkspace(config: Config, folder: string): Config {
  return { ...config, workspaceRoot: folder, workspaceFrom: 'saved', database: path.join(folder, DATABASE_NAME) }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const root = path.resolve(env.SCOPE_ROOT || path.join(import.meta.dirname, '..', '..'))
  const port = Number(env.SCOPE_PORT || DEFAULT_PORT)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('SCOPE_PORT has to be a port number.')
  const config: Config = {
    root,
    database: path.join(defaultWorkspace(root), DATABASE_NAME),
    modelsDir: path.join(root, 'models'),
    distDir: path.join(root, 'client', 'dist'),
    port,
    workspaceRoot: defaultWorkspace(root),
    workspaceFrom: 'default',
    selectionFile: path.join(root, '.scope-workspace.json'),
  }
  if (env.SCOPE_PROJECT_DB) {
    const database = path.resolve(env.SCOPE_PROJECT_DB)
    // A database with another name gets a workspace of its own, so a scratch one beside the real
    // database never puts files into the real workspace.
    const workspaceRoot = path.basename(database) === DATABASE_NAME ? path.dirname(database) : `${database}.workspace`
    return { ...config, database, workspaceRoot, workspaceFrom: 'environment' }
  }
  // A damaged choice leaves the default here; opening the workspace reports it.
  const saved = readSelection(root)
  return typeof saved === 'string' ? config : withWorkspace(config, saved.path)
}

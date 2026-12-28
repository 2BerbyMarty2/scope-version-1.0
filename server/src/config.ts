import path from 'node:path'

// Where the server reads and writes. Everything hangs off one root (SCOPE_ROOT, else this repository), so
// pointing it somewhere else leaves the repository's own models and database alone.
export interface Config {
  root: string
  database: string
  modelsDir: string
  // The built app, served when it is there.
  distDir: string
  port: number
}

export const DEFAULT_PORT = 5174

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const root = path.resolve(env.SCOPE_ROOT || path.join(import.meta.dirname, '..', '..'))
  const port = Number(env.SCOPE_PORT || DEFAULT_PORT)
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('SCOPE_PORT has to be a port number.')
  return {
    root,
    database: path.resolve(env.SCOPE_PROJECT_DB || path.join(root, 'data', '.scope', 'projects.sqlite')),
    modelsDir: path.join(root, 'models'),
    distDir: path.join(root, 'client', 'dist'),
    port,
  }
}

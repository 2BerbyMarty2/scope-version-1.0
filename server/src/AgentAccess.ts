import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'
import { agentLevel, type AgentLevel, type AgentSetup } from '../../client/src/data/agentSchema.ts'
import { loadConfig, type Config } from './config.ts'

// Whether an agent app may use /api/agent/*, kept in agent.json beside the database with the key it
// has to send. Read on every request, so a change counts at once. Missing or damaged means off.

const stored = z.object({ level: agentLevel, key: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })

export const agentFile = (databasePath: string) => path.join(path.dirname(databasePath), 'agent.json')

export function readAgentFile(databasePath: string): z.infer<typeof stored> | undefined {
  try {
    return stored.parse(JSON.parse(readFileSync(agentFile(databasePath), 'utf8')))
  } catch {
    return undefined
  }
}

// How to start the MCP program so that it finds a server with this configuration, listening on `port`.
export function setupFor(config: Config, port: number): AgentSetup {
  const usual = loadConfig({})
  const env: Record<string, string> = {}
  if (config.root !== usual.root) env.SCOPE_ROOT = config.root
  // The database is normally found from the root.
  if (config.database !== loadConfig({ SCOPE_ROOT: config.root }).database) env.SCOPE_PROJECT_DB = config.database
  if (port !== usual.port) env.SCOPE_PORT = String(port)
  return {
    node: process.execPath, program: path.join(import.meta.dirname, 'mcp', 'index.ts'), env,
    windows: process.platform === 'win32',
  }
}

export function agentAccess(databasePath: string) {
  const file = agentFile(databasePath)
  return {
    level: (): AgentLevel => readAgentFile(databasePath)?.level ?? 'off',

    setLevel(level: AgentLevel) {
      // The key stays, so an agent app doesn't need to be set up again. A damaged file gets a new one.
      const key = readAgentFile(databasePath)?.key ?? randomBytes(32).toString('base64url')
      mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      const temporary = `${file}.${randomUUID()}.tmp`
      try {
        writeFileSync(temporary, JSON.stringify({ level, key }) + '\n', { mode: 0o600, flag: 'wx' })
        renameSync(temporary, file)
      } finally {
        rmSync(temporary, { force: true })
      }
    },

    // Whether this is the key, compared in constant time.
    accepts(key: string): boolean {
      const saved = readAgentFile(databasePath)?.key
      const given = Buffer.from(key)
      return saved !== undefined && given.length === saved.length && timingSafeEqual(given, Buffer.from(saved))
    },
  }
}

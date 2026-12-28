import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import { claudeCodeCommand, claudeDesktopConfig, quote } from '../../client/src/data/agentSetup.ts'
import { setupFor } from '../src/AgentAccess.ts'
import { loadConfig } from '../src/config.ts'

// What Settings shows for connecting an agent app. Only paths are worked out here: nothing is opened.

test('only values that differ from the defaults are passed on', () => {
  assert.deepEqual(setupFor(loadConfig({}), 5174).env, {})
  const root = path.resolve('/elsewhere/demo')
  // A database at its usual place under another root needs no value of its own.
  assert.deepEqual(setupFor(loadConfig({ SCOPE_ROOT: root }), 5274).env, { SCOPE_ROOT: root, SCOPE_PORT: '5274' })
  const database = path.resolve('/elsewhere/my.sqlite')
  assert.deepEqual(setupFor(loadConfig({ SCOPE_PROJECT_DB: database }), 5174).env, { SCOPE_PROJECT_DB: database })
})

const awkward = ["/a b/it's", '/plain/path', '$HOME `x` "y" \\z; rm', 'SCOPE_ROOT=/My Files (2)', '']

test('a POSIX shell reads the quoted values back unchanged', { skip: process.platform === 'win32' }, () => {
  const output = execFileSync('/bin/sh', ['-c', `printf '%s\\0' ${awkward.map((value) => quote(value, false)).join(' ')}`], { encoding: 'utf8' })
  assert.deepEqual(output.split('\0').slice(0, -1), awkward)
})

test('the Claude Code command and the Claude Desktop settings', () => {
  const setup = { node: '/usr/bin/node', program: "/Users/a b/it's/index.ts", env: {}, windows: false }
  assert.equal(claudeCodeCommand(setup),
    "claude mcp add --scope user scope -- /usr/bin/node '/Users/a b/it'\\''s/index.ts'")
  assert.deepEqual(JSON.parse(claudeDesktopConfig(setup)),
    { mcpServers: { scope: { command: setup.node, args: [setup.program] } } })

  const windows = {
    node: 'C:\\Program Files\\nodejs\\node.exe', program: "C:\\Users\\O'Brien\\index.ts",
    env: { SCOPE_PORT: '5274', SCOPE_ROOT: 'D:\\demo' }, windows: true,
  }
  assert.equal(claudeCodeCommand(windows), "claude mcp add --scope user scope -e SCOPE_PORT=5274 -e SCOPE_ROOT=D:\\demo " +
    "-- 'C:\\Program Files\\nodejs\\node.exe' 'C:\\Users\\O''Brien\\index.ts'")
  assert.deepEqual(JSON.parse(claudeDesktopConfig(windows)).mcpServers.scope.env, windows.env)
})

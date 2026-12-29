import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { after, test } from 'node:test'
import { startServer } from '../src/app.ts'
import { loadConfig, readSelection, type Config } from '../src/config.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import {
  allowedPlace, applyLocate, applyRestore, createWorkspace, examineLocate, examineRestore, inspectDatabase,
  makeWorkspaceFolder, openWorkspace,
} from '../src/Workspace.ts'

// Every root is a temporary one: the repository's data is never opened.
const temporary = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-workspace-')))
after(() => rm(temporary, { recursive: true, force: true }))

let count = 0
function newRoot() {
  const root = path.join(temporary, `root-${++count}`)
  mkdirSync(path.join(root, 'client'), { recursive: true })
  return root
}
const load = (root: string, env: Record<string, string> = {}) => loadConfig({ SCOPE_ROOT: root, ...env })
const databaseId = (config: Config) => {
  const found = inspectDatabase(config.database)
  return found.kind === 'database' ? found.id : null
}
const manifestId = (folder: string) => JSON.parse(readFileSync(path.join(folder, 'workspace.json'), 'utf8')).workspaceId
const selectedId = (root: string) => {
  const selection = readSelection(root)
  return typeof selection === 'string' ? selection : selection.workspaceId
}
function ready(config: Config) {
  const opened = openWorkspace(config)
  assert.equal(opened.state, 'ready', 'message' in opened ? opened.message : '')
  return (opened as { id: string }).id
}
const state = (root: string) => openWorkspace(load(root)).state
const withDb = (file: string, sql: string) => { const db = new DatabaseSync(file); db.exec(sql); db.close() }

test('a fresh root gets samples and one ID in three places, and keeps them', () => {
  const root = newRoot()
  const config = load(root)
  const id = ready(config)
  assert.deepEqual([databaseId(config), manifestId(config.workspaceRoot), selectedId(root)], [id, id, id])
  const found = inspectDatabase(config.database)
  assert.equal(found.kind === 'database' && found.projects, 2)
  assert.equal(ready(load(root)), id)
})

test('a version 8 database is upgraded once, with its projects and a backup', () => {
  const root = newRoot()
  const config = load(root)
  ready(config)
  rmSync(config.selectionFile)
  rmSync(path.join(config.workspaceRoot, 'workspace.json'))
  withDb(config.database, 'DROP TABLE workspace; PRAGMA user_version = 8')
  const id = ready(load(root))
  assert.equal(readdirSync(config.workspaceRoot).filter((name) => name.includes('.v8-')).length, 1)
  assert.deepEqual([databaseId(config), selectedId(root)], [id, id])
})

test('a missing database is never replaced by an empty one', () => {
  for (const trace of ['selection', 'runs', 'backup']) {
    const root = newRoot()
    const config = load(root)
    ready(config)
    rmSync(config.database)
    if (trace !== 'selection') {
      rmSync(config.selectionFile)
      rmSync(path.join(config.workspaceRoot, 'workspace.json'))
      if (trace === 'runs') mkdirSync(path.join(config.workspaceRoot, 'runs'))
      else writeFileSync(`${config.database}.v8-x.bak`, '')
    }
    assert.equal(state(root), 'missing', trace)
    assert.throws(() => new ProjectRepository(config.database, { create: false }))
    assert.equal(existsSync(config.database), false, trace)
  }
  const root = newRoot()
  ready(load(root))
  rmSync(load(root).workspaceRoot, { recursive: true })
  assert.equal(state(root), 'missing')
  assert.equal(existsSync(load(root).workspaceRoot), false)
})

test('a moved workspace is located once, also by its parent folder', () => {
  for (const pickParent of [false, true]) {
    const root = newRoot()
    const id = ready(load(root))
    const parent = path.join(temporary, `moved-${count}`)
    mkdirSync(parent)
    const moved = path.join(parent, '.scope')
    renameSync(load(root).workspaceRoot, moved)
    assert.equal(state(root), 'missing')
    const picked = pickParent ? parent : moved
    assert.equal(examineLocate(load(root), picked).same, true)
    assert.equal(ready(applyLocate(load(root), picked)), id)
    assert.equal(load(root).workspaceRoot, moved)
    assert.equal(ready(load(root)), id)
  }
})

test('a whole root that moved opens without asking', () => {
  const root = newRoot()
  const id = ready(load(root))
  renameSync(root, `${root}-moved`)
  assert.equal(ready(load(`${root}-moved`)), id)
})

test('IDs that disagree are a mismatch', () => {
  const other = newRoot()
  ready(load(other))
  const root = newRoot()
  const config = load(root)
  const id = ready(config)
  cpSync(load(other).database, config.database)
  assert.equal(state(root), 'mismatched')
  withDb(config.database, `UPDATE workspace SET id = '${id}'`)
  const manifest = path.join(config.workspaceRoot, 'workspace.json')
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(id, manifestId(load(other).workspaceRoot)))
  assert.equal(state(root), 'mismatched')
})

test('damaged files: what is repaired, and what is left alone', () => {
  const root = newRoot()
  const config = load(root)
  const id = ready(config)
  writeFileSync(path.join(config.workspaceRoot, 'workspace.json'), 'no')
  assert.equal(ready(load(root)), id)
  assert.equal(manifestId(config.workspaceRoot), id)

  writeFileSync(config.selectionFile, 'no')
  assert.equal(state(root), 'missing')
  rmSync(config.selectionFile)

  withDb(config.database, 'PRAGMA user_version = 99')
  const newer = readFileSync(config.database)
  assert.equal(state(root), 'newer')
  assert.deepEqual(readFileSync(config.database), newer)

  writeFileSync(config.database, 'this is text')
  assert.equal(state(root), 'unreadable')
  assert.equal(readFileSync(config.database, 'utf8'), 'this is text')
})

test('restoring replaces nothing for good', () => {
  const root = newRoot()
  const config = load(root)
  const id = ready(config)
  const backup = path.join(temporary, `backup-${count}.sqlite`)
  const db = new ProjectRepository(config.database, { create: false })
  db.backupTo(backup)
  db.close()

  writeFileSync(config.database, 'damaged')
  assert.equal(examineRestore(config, backup).target, 'here')
  assert.equal(ready(applyRestore(config, backup, config.workspaceRoot)), id)
  const kept = readdirSync(config.workspaceRoot).find((name) => name.includes('.replaced-'))!
  assert.equal(readFileSync(path.join(config.workspaceRoot, kept), 'utf8'), 'damaged')

  // Another workspace's backup goes to a new folder.
  const other = newRoot()
  ready(load(other))
  assert.equal(examineRestore(config, load(other).database).target, 'new')
  const folder = makeWorkspaceFolder(config, temporary)
  const next = applyRestore(config, load(other).database, folder)
  assert.equal(ready(next), manifestId(load(other).workspaceRoot))
  assert.equal(load(root).workspaceRoot, folder)
  assert.throws(() => makeWorkspaceFolder(config, temporary), /already has/)
  assert.throws(() => examineRestore(config, config.selectionFile), /not a S\.C\.O\.P\.E\. database/)
})

test('a restore that fails part way changes nothing', () => {
  const root = newRoot()
  const config = load(root)
  ready(config)
  const other = newRoot()
  ready(load(other))
  const manifest = path.join(config.workspaceRoot, 'workspace.json')
  rmSync(manifest)
  mkdirSync(manifest)
  const before = [readFileSync(config.database), readFileSync(config.selectionFile)]
  assert.throws(() => applyRestore(config, load(other).database, config.workspaceRoot), /Nothing was replaced/)
  assert.deepEqual([readFileSync(config.database), readFileSync(config.selectionFile)], before)
})

test('an old backup without an ID takes the expected one', () => {
  const root = newRoot()
  const config = load(root)
  const id = ready(config)
  withDb(config.database, 'DROP TABLE workspace; PRAGMA user_version = 8')
  assert.equal(ready(load(root)), id)
  assert.equal(databaseId(config), id)
})

test('creating a workspace, and the places that are refused', () => {
  const root = newRoot()
  const config = load(root)
  const next = createWorkspace(config, path.join(temporary, `created-${count}`))
  ready(next)
  assert.equal(load(root).workspaceRoot, next.workspaceRoot)
  assert.throws(() => createWorkspace(config, next.workspaceRoot), /already holds/)

  assert.equal(allowedPlace(config, path.join(root, 'client', 'here')), false)
  assert.equal(allowedPlace(config, path.join(root, 'data', 'here')), true)
  assert.equal(allowedPlace(config, path.join(temporary, 'outside')), true)
  if (process.platform !== 'win32') {
    const link = path.join(temporary, `link-${count}`)
    symlinkSync(path.join(root, 'client'), link)
    assert.equal(allowedPlace(config, path.join(link, 'deeper')), false)
  }
})

test('SCOPE_PROJECT_DB never uses the selection, and a scratch file gets its own folder', () => {
  const root = newRoot()
  ready(load(root))
  const selection = readFileSync(load(root).selectionFile, 'utf8')
  const scratch = load(root, { SCOPE_PROJECT_DB: path.join(root, 'data', '.scope', 'scratch.sqlite') })
  assert.equal(scratch.workspaceRoot, `${scratch.database}.workspace`)
  ready(scratch)
  assert.equal(readFileSync(scratch.selectionFile, 'utf8'), selection)
  const named = load(root, { SCOPE_PROJECT_DB: path.join(temporary, `named-${count}`, 'projects.sqlite') })
  assert.equal(named.workspaceRoot, path.dirname(named.database))
  ready(named)
})

test('the server without a workspace: 503, nothing created, and recovery from the page', { timeout: 20_000 }, async () => {
  const root = newRoot()
  const config = load(root, { SCOPE_PORT: '0' })
  const server = await startServer(config)
  const base = `http://localhost:${server.port}`
  const get = async (url: string) => {
    const reply = await fetch(base + url)
    return { status: reply.status, body: await reply.json() as Record<string, unknown> }
  }
  const post = (url: string, body: unknown, origin = base) => fetch(base + url, {
    method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
  try {
    assert.equal(server.workspace.state, 'ready')
    assert.equal((await get('/api/projects')).status, 200)
    assert.equal((await post('/api/workspace/create', { place: 'default' })).status, 409)

    // Taken away while the server holds it open.
    rmSync(config.workspaceRoot, { recursive: true })
    for (const url of ['/api/projects', '/api/training/runs?project=x', '/api/agent/projects', '/api/system/backup-db']) {
      const reply = await get(url)
      assert.equal(reply.status, 503, url)
      assert.equal(reply.body.code, 'workspace')
      assert.doesNotMatch(String(reply.body.error), /scope-workspace-/)
    }
    assert.equal((await get('/api/model-folders')).status, 200)
    assert.equal((await get('/api/workspace')).body.state, 'missing')
    assert.equal(existsSync(config.database), false)

    assert.equal((await post('/api/workspace/create', { place: 'default' }, 'http://attacker.example')).status, 403)
    const made = await post('/api/workspace/create', { place: 'default' })
    assert.equal(made.status, 200)
    assert.equal((await made.json() as { state: string }).state, 'ready')
    assert.equal((await get('/api/projects')).status, 200)
  } finally {
    await server.close()
  }
})

test('a server that loses the port leaves the database as it was', async () => {
  const root = newRoot()
  const config = load(root)
  ready(config)
  withDb(config.database, 'DROP TABLE workspace; PRAGMA user_version = 8')
  const other = await startServer(load(newRoot(), { SCOPE_PORT: '0' }))
  try {
    await assert.rejects(startServer({ ...config, port: other.port }))
    const found = inspectDatabase(config.database)
    assert.equal(found.kind === 'database' && found.version, 8)
  } finally {
    await other.close()
  }
})

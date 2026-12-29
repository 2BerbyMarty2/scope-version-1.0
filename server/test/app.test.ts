import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { request, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { createStep, OP_DEFINITIONS } from '@scope/shared/preprocessSteps'
import { startServer } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'

// The server as a whole, listening on a random port with its root in a temporary folder, so nothing of
// the repository's is read or written. Python modules it would run are stand-ins in that root.

const root = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-app-')))
after(() => rm(root, { recursive: true, force: true }))

const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}
put('client/dist/index.html', '<!doctype html><title>the app</title>')
put('client/dist/assets/app.js', 'console.log(1)')
put('models/mine/model.json', '{"id":"mine"}')
put('models/mine/weights.pt', '1234')
put('models/.download-1/part.pt', '12')
// Folder picker: "confirms" the path it was asked about, without opening anything.
put('file_manager/__init__.py', '')
put('file_manager/project_images.py', 'import json, sys\nprint(json.dumps({"status": "ok", "value": sys.argv[2]}))\n')
// Folder preprocessing: reports one image, then waits until the test lets it finish.
put('vision/__init__.py', '')
put('vision/project_batch.py', `import json, os, sys, time
job = json.load(sys.stdin)
with open(os.path.join(job["source"], "pid"), "w") as f:
    f.write(str(os.getpid()))
print(json.dumps({"done": 1, "total": 2}), file=sys.stderr, flush=True)
while not os.path.exists(os.path.join(job["source"], "go")):
    time.sleep(0.02)
print(json.dumps({"status": "ok", "value": {"name": "out", "path": job["destination"], "written": 2, "failed": []}}))
`)

const python = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['--version']).status === 0

interface Reply { status: number; headers: IncomingMessage['headers']; text: string; json: () => any }

let port = 0
let close: () => Promise<void>

before(async () => {
  ({ port, close } = await startServer(loadConfig({ SCOPE_ROOT: root, SCOPE_PORT: '0' })))
})
after(() => close())

// node:http rather than fetch, which doesn't let a test choose the Host, and sends paths as they are.
function open(url: string, options: { method?: string; headers?: OutgoingHttpHeaders; body?: string; address?: string } = {}) {
  const req = request({
    host: options.address ?? '127.0.0.1', port, path: url, method: options.method ?? 'GET',
    headers: {
      host: `localhost:${port}`,
      // Node sends a DELETE's body unframed unless it is told the length.
      ...(options.body !== undefined && { 'content-length': Buffer.byteLength(options.body) }),
      ...options.headers,
    },
    agent: false,
  })
  const response = new Promise<IncomingMessage>((resolve, reject) => { req.on('response', resolve); req.on('error', reject) })
  req.end(options.body)
  return { req, response }
}

async function call(url: string, options: Parameters<typeof open>[1] = {}): Promise<Reply> {
  const res = await open(url, options).response
  res.setEncoding('utf8')
  let text = ''
  for await (const chunk of res) text += chunk
  return { status: res.statusCode!, headers: res.headers, text, json: () => JSON.parse(text) }
}

const write = (url: string, body: unknown, method = 'POST', headers: OutgoingHttpHeaders = {}) => call(url, {
  method, body: JSON.stringify(body),
  headers: { 'content-type': 'application/json', origin: `http://localhost:${port}`, ...headers },
})

test('the root decides every path, and only SCOPE_PROJECT_DB can move the database', () => {
  const config = loadConfig({ SCOPE_ROOT: root })
  assert.equal(config.database, path.join(root, 'data', '.scope', 'projects.sqlite'))
  assert.equal(config.modelsDir, path.join(root, 'models'))
  assert.equal(config.distDir, path.join(root, 'client', 'dist'))
  assert.equal(config.port, 5174)
  assert.equal(loadConfig({ SCOPE_ROOT: root, SCOPE_PROJECT_DB: path.join(root, 'x.sqlite') }).database, path.join(root, 'x.sqlite'))
  assert.throws(() => loadConfig({ SCOPE_PORT: 'no' }))
})

test('a foreign Host gets nothing, not even a file', async () => {
  for (const url of ['/', '/index.html', '/assets/app.js', '/api/projects', '/api/model-folders', '/api/system', '/api/nothing', '/%']) {
    const reply = await call(url, { headers: { host: `attacker.example:${port}` } })
    assert.equal(reply.status, 403, url)
    assert.doesNotMatch(reply.text, /<title>|console\.log/)
  }
  for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]) {
    assert.equal((await call('/api/projects', { headers: { host } })).status, 200, host)
  }
})

test('writes from another origin or site are refused', async () => {
  const project = { name: 'No', modelIds: [], directories: [] }
  const writes: [string, string][] = [
    ['POST', '/api/projects'], ['POST', '/api/models/downloads'], ['POST', '/api/training/runs?project=x'],
    ['POST', '/api/project-images/choose?path=/tmp'], ['PATCH', '/api/projects/x'], ['DELETE', '/api/models/mine'],
  ]
  for (const [method, url] of writes) {
    for (const origin of ['http://attacker.example', `http://localhost:${port + 1}`]) {
      assert.equal((await write(url, project, method, { origin })).status, 403, `${method} ${url} ${origin}`)
    }
  }
  assert.equal((await call('/api/projects', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
  assert.equal((await call('/api/model-folders', { headers: { 'sec-fetch-site': 'same-site' } })).status, 403)
  assert.ok(existsSync(path.join(root, 'models', 'mine', 'model.json')))
  assert.ok(!(await call('/api/projects')).json().some((entry: { name: string }) => entry.name === 'No'))
})

test('a project goes in and comes back, on both loopback addresses', async () => {
  const made = await write('/api/projects', { name: 'Round trip', modelIds: [], directories: [] })
  assert.equal(made.status, 201)
  assert.match(made.headers['content-type']!, /^application\/json/)
  const list = (await call('/api/projects', { address: 'localhost' })).json()
  assert.ok(list.some((entry: { id: string }) => entry.id === made.json().id))
  assert.ok(existsSync(path.join(root, 'data', '.scope', 'projects.sqlite')))
})

test('unknown API addresses answer in JSON, and bad input keeps its own message', async () => {
  for (const url of ['/api', '/api/nothing', '/api/system/nothing']) {
    const reply = await call(url, { headers: { accept: 'text/html' } })
    assert.equal(reply.status, 404, url)
    assert.equal(typeof reply.json().error, 'string')
  }
  assert.equal((await call('/api/models/%E0%A4%A/usage')).status, 400)
  const text = await call('/api/projects', { method: 'POST', body: '{}', headers: { origin: `http://localhost:${port}`, 'content-type': 'text/plain' } })
  assert.equal(text.status, 415)
})

test('the model folders are listed, without hidden ones', async () => {
  const folders = (await call('/api/model-folders')).json()
  assert.deepEqual(folders.map((folder: { id: string }) => folder.id), ['mine'])
  assert.deepEqual(folders[0].info, { id: 'mine' })
  assert.deepEqual(folders[0].files.find((file: { name: string }) => file.name === 'weights.pt'), { name: 'weights.pt', size: 4 })
})

test('a large body is read up to the limit of the API, not of the framework', async () => {
  // Fastify's own limit is 1 MB; the handlers allow 2 MB.
  const under = await write('/api/projects', { name: 'Big', modelIds: [], directories: [], unused: 'x'.repeat(1_500_000) })
  assert.equal(under.status, 201)
  const over = await write('/api/projects', { unused: 'x'.repeat(2_100_000) })
  assert.equal(over.status, 413)
  assert.equal(over.json().error, 'The project data is too large.')
})

describe('a background job', { skip: !python }, () => {
  const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
  async function until<T>(read: () => Promise<T> | T, done: (value: T) => boolean): Promise<T> {
    for (let tries = 0; ; tries++) {
      const value = await read()
      if (done(value) || tries >= 300) return value
      await sleep(20)
    }
  }
  const job = async (id: string) => (await call(`/api/exports/jobs/${id}`)).json()

  // A project with its folders confirmed, and the request that preprocesses one into the other.
  async function prepare(name: string) {
    const source = path.join(root, 'images', name)
    mkdirSync(source, { recursive: true })
    const directories = [{ id: 'in', path: source, access: 'read' }, { id: 'out', path: `${source}-out`, access: 'write' }]
    mkdirSync(`${source}-out`, { recursive: true })
    const project = (await write('/api/projects', { name, modelIds: [], directories })).json()
    const query = new URLSearchParams({ path: source, project: project.id, directory: 'in' })
    const grant = (await write(`/api/project-images/choose?${query}`, {})).json().grant
    const save = await write(`/api/project-images/choose-destination?${new URLSearchParams({ start: `${source}-out` })}`, {})
    const body = {
      project: project.id, source: { directory: 'in', grant }, destination: { grant: save.json().grant },
      steps: [createStep(OP_DEFINITIONS[0])],
    }
    const pid = () => until(() => existsSync(path.join(source, 'pid')) ? Number(readFileSync(path.join(source, 'pid'), 'utf8')) : 0, Boolean)
    return { source, project, body, pid, finish: () => writeFileSync(path.join(source, 'go'), '') }
  }
  const startRun = async (body: unknown) => {
    const reply = await write('/api/exports/folder-runs', body)
    assert.equal(reply.status, 202, reply.text)
    return reply.json()
  }

  test('goes on after its request, one at a time, and reports its progress', { timeout: 20_000 }, async () => {
    const { project, body, finish } = await prepare('goes-on')
    // The reply comes while the program is still waiting.
    const started = await startRun(body)
    assert.deepEqual([started.state, started.kind, started.projectId], ['running', 'preprocess', project.id])
    const progressed = await until(() => job(started.id), (value) => value.done === 1)
    assert.deepEqual([progressed.done, progressed.total, progressed.state], [1, 2, 'running'])

    assert.equal((await write('/api/exports/folder-runs', body)).status, 409)
    const deleted = await write(`/api/projects/${project.id}`, {}, 'DELETE')
    assert.equal(deleted.status, 409)
    assert.match(deleted.json().error, /preprocessing/)
    // Letting go of the folder doesn't take it from a run that was started with it.
    await write(`/api/project-images/grant?grant=${body.source.grant}`, {}, 'DELETE')

    finish()
    const ended = await until(() => job(started.id), (value) => value.state !== 'running')
    assert.deepEqual([ended.state, ended.result.written, ended.error], ['completed', 2, null])
    assert.deepEqual((await call(`/api/exports/jobs?project=${project.id}`)).json(), [ended])
    assert.deepEqual((await call('/api/exports/jobs?project=other')).json(), [])
    assert.equal((await write(`/api/exports/jobs/${started.id}/cancel`, {})).json().state, 'completed')
    // That grant is gone, so it can't start another.
    assert.equal((await write('/api/exports/folder-runs', body)).status, 403)
    assert.equal((await write(`/api/projects/${project.id}`, {}, 'DELETE')).status, 200)
  })

  test('cancelling stops the program', { timeout: 20_000 }, async () => {
    const { body, pid } = await prepare('cancelled')
    const started = await startRun(body)
    const running = await pid()
    assert.ok(['cancelling', 'cancelled'].includes((await write(`/api/exports/jobs/${started.id}/cancel`, {})).json().state))
    const ended = await until(() => job(started.id), (value) => value.state === 'cancelled')
    assert.deepEqual([ended.state, ended.result, ended.error], ['cancelled', null, null])
    assert.equal(alive(running), false)
  })

  test('is only for the app itself', async () => {
    for (const url of ['/api/exports/jobs', '/api/exports/folder-runs', '/api/exports/jobs/x/cancel']) {
      assert.equal((await write(url, {}, 'POST', { origin: 'http://attacker.example' })).status, 403, url)
      assert.equal((await call(url, { method: 'POST' })).status, 403, url)
    }
    assert.equal((await call('/api/exports/jobs?project=x', { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
    assert.equal((await call('/api/exports/jobs/unknown')).status, 404)
    assert.equal((await write('/api/exports/nothing', {})).status, 404)
  })

  // Last: it closes the server, and starts another for the tests after.
  test('closing the server stops the program', { timeout: 20_000 }, async () => {
    const { body, pid } = await prepare('closed')
    await startRun(body)
    const running = await pid()
    await close()
    assert.equal(alive(running), false)
    ;({ port, close } = await startServer(loadConfig({ SCOPE_ROOT: root, SCOPE_PORT: '0' })))
  })
})

test('the built app is served, and its pages fall back to it', async () => {
  for (const url of ['/', '/models/yolo11n', '/project/1/graph', '/models/mine.v2']) {
    const reply = await call(url, { headers: { accept: 'text/html' } })
    assert.equal(reply.status, 200, url)
    assert.match(reply.text, /the app/)
  }
  assert.equal((await call('/assets/app.js')).text, 'console.log(1)')
  assert.match((await call('/')).text, /the app/)
  assert.equal((await call('/assets/gone.js', { headers: { accept: 'text/html' } })).status, 404)
  assert.equal((await call('/nothing.png', { headers: { accept: 'image/png' } })).status, 404)
})

test('neither the database nor any other file outside the app can be asked for', async () => {
  put('outside.txt', 'SQLite format 3 stand-in')
  put('client/dist/copy.sqlite', 'SQLite format 3 stand-in')
  if (process.platform !== 'win32') symlinkSync(path.join(root, 'data', '.scope', 'projects.sqlite'), path.join(root, 'client', 'dist', 'linked.sqlite'))
  const database = path.join(root, 'data', '.scope', 'projects.sqlite')
  for (const url of [
    '/data/.scope/projects.sqlite', '/../../data/.scope/projects.sqlite', '/%2e%2e/%2e%2e/data/.scope/projects.sqlite',
    '/..%2f..%2fdata%2f.scope%2fprojects.sqlite', '/assets/..%2f..%2f..%2foutside.txt', '/assets/%2e%2e/%2e%2e/%2e%2e/outside.txt',
    '/..%5c..%5coutside.txt', '//outside.txt', `/${database}`, '/copy.sqlite', '/copy%2Esqlite', '/linked.sqlite',
  ]) {
    const reply = await call(url)
    assert.doesNotMatch(reply.text, /SQLite format/, url)
  }
})

test('index.ts says when the port is taken, and stops cleanly when asked', { timeout: 20_000 }, async () => {
  const entry = path.join(import.meta.dirname, '..', 'src', 'index.ts')
  const run = (env: Record<string, string>) => {
    const child = spawn(process.execPath, [entry], { env: { ...process.env, SCOPE_ROOT: root, SCOPE_PROJECT_DB: '', ...env } })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    const exit = new Promise<number | null>((resolve) => child.on('close', resolve))
    return { child, exit, output: () => output }
  }
  const taken = run({ SCOPE_PORT: String(port) })
  assert.equal(await taken.exit, 1)
  assert.match(taken.output(), new RegExp(`Port ${port} is already in use`))

  const server = run({ SCOPE_PORT: '0' })
  for (let i = 0; i < 500 && !server.output().includes('http://'); i++) await sleep(10)
  server.child.kill('SIGTERM')
  assert.equal(await server.exit, process.platform === 'win32' ? null : 0, server.output())
})

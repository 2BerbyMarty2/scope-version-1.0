import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { mkdtemp, realpath, rm } from 'node:fs/promises'
import { request, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { after, before, describe, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/client'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { startServer } from '../src/app.ts'
import { loadConfig } from '../src/config.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { redact } from '../src/redact.ts'

// Read-only agent access against a whole server in a temporary root. The Python modules it runs are
// stand-ins there, and the MCP program is the real one.

// A space in the path, which the redaction has to cope with.
const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope agent-')))
const root = path.join(base, 'app root')
after(() => rm(base, { recursive: true, force: true }))

const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}
put('models/leaf/model.json', '{"name":"Leaf finder","type":"detection"}')
put('models/leaf/w.pt', 'abc')
put('models/sorter/model.json', '{"name":"Sorter","type":"classification"}')
put('models/sorter/w.pt', 'abc')
put('models/waiting/model.json', '{"name":"Not downloaded","type":"detection"}')
put('file_manager/__init__.py', '')
put('file_manager/project_images.py', `import json, sys
value = {"total": 7, "reviewed": 3, "needsCheck": 1, "offset": 0, "moved": [], "images": [], "next": None, "selectedIndex": None} if sys.argv[1] == "list" else sys.argv[2]
print(json.dumps({"status": "ok", "value": value}))
`)
// Says where everything is, as a training library would, and finishes one epoch.
put('vision/__init__.py', '')
put('vision/train_worker.py', `import json, os, sys, datetime
run = sys.argv[1]
job = json.load(open(os.path.join(run, "config.json")))
print("noise\\n" * 100)
print("dataset " + job["dataset"] + "/images/train/holiday photo 1.jpg is corrupt")
print("run " + run + "/train")
print("home " + os.path.expanduser("~") + "/secret notes/a.yaml and " + os.getcwd())
print("python /opt/some where/lib/site.py, also holiday photo 1.jpg and other.png")
now = datetime.datetime.now(datetime.timezone.utc).isoformat()
epoch = {"epoch": 1, "boxLoss": 1, "clsLoss": 1, "dflLoss": 1, "precision": 0.5, "recall": 0.5, "map50": 0.6, "map5095": 0.4}
json.dump({"state": "failed", "startedAt": now, "finishedAt": now, "updatedAt": now, "epoch": 1, "device": "cpu",
    "metrics": [epoch], "error": "Could not read " + job["dataset"] + "/data.yaml", "versions": {}, "best": None},
    open(os.path.join(run, "status.json"), "w"))
`)

const python = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['--version']).status === 0
const photos = path.join(base, 'My Photos')
const datasets = path.join(base, 'data sets', 'leaves-v1')
mkdirSync(photos)
mkdirSync(datasets, { recursive: true })
writeFileSync(path.join(datasets, 'manifest.json'), JSON.stringify({ images: [{ file: 'holiday photo 1.jpg' }] }))

const config = loadConfig({ SCOPE_ROOT: root, SCOPE_PORT: '0' })
let port = 0
let close: () => Promise<void>
let project = ''

before(async () => {
  const db = new ProjectRepository(config.database)
  project = db.create({
    name: 'Leaves', description: 'PRIVATE DESCRIPTION', tags: ['field'], modelIds: ['leaf'],
    directories: [
      { id: 'counted', path: photos, access: 'read' },
      { id: 'unknown', path: 'C:\\Users\\someone\\Field Work\\', access: 'read' },
    ],
  }).id
  db.recordExport(project, {
    name: 'leaves-v1', path: datasets, classes: ['leaf'], leftOut: 0, cutBoxes: 0, droppedBoxes: 0,
    counts: { train: { images: 3, boxes: [3] }, val: { images: 1, boxes: [1] } },
    split: { train: 80, val: 20, test: 0 }, seed: 1, recipe: null,
  })
  db.close()
  ;({ port, close } = await startServer(config))
})
after(() => close())

async function call(url: string, options: { method?: string; headers?: OutgoingHttpHeaders; body?: unknown } = {}) {
  const body = options.body === undefined ? undefined : JSON.stringify(options.body)
  const req = request({
    host: '127.0.0.1', port, path: url, method: options.method ?? 'GET', agent: false,
    headers: {
      host: `localhost:${port}`,
      ...(body !== undefined && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) }),
      ...options.headers,
    },
  })
  const res = await new Promise<IncomingMessage>((resolve, reject) => { req.on('response', resolve); req.on('error', reject); req.end(body) })
  res.setEncoding('utf8')
  let text = ''
  for await (const chunk of res) text += chunk
  return { status: res.statusCode!, text, json: () => JSON.parse(text) }
}

const own = () => ({ origin: `http://localhost:${port}` })
const setLevel = (level: string, headers: OutgoingHttpHeaders = own()) =>
  call('/api/agent-access', { method: 'PUT', body: { level }, headers })
const key = () => JSON.parse(readFileSync(path.join(path.dirname(config.database), 'agent.json'), 'utf8')).key as string
const agent = (url: string, headers: OutgoingHttpHeaders = {}) =>
  call(`/api/agent/${url}`, { headers: { authorization: `Bearer ${key()}`, ...headers } })

const PRIVATE = () => [homedir(), base, root, 'holiday', 'PRIVATE', 'some where', 'someone', 'secret notes']
function assertPrivate(text: string) {
  for (const secret of PRIVATE()) {
    assert.ok(!text.includes(secret) && !text.includes(JSON.stringify(secret).slice(1, -1)), `${secret} in ${text}`)
  }
}

test('access is off until the app\'s own page turns it on, and the key is never sent', async () => {
  const initial = (await call('/api/agent-access')).json()
  assert.equal(initial.level, 'off')
  assert.deepEqual(initial.setup, {
    node: process.execPath, program: path.join(import.meta.dirname, '..', 'src', 'mcp', 'index.ts'),
    env: { SCOPE_ROOT: root, SCOPE_PORT: String(port) }, windows: process.platform === 'win32',
  })
  const off = await call('/api/agent/projects', { headers: { authorization: 'Bearer nothing' } })
  assert.equal(off.status, 403)
  assert.match(off.json().error, /Agent access is off/)

  assert.equal((await setLevel('look', {})).status, 403)
  assert.equal((await setLevel('look', { origin: 'http://attacker.example' })).status, 403)
  assert.equal((await setLevel('look', { ...own(), 'sec-fetch-site': 'cross-site' })).status, 403)
  assert.equal((await setLevel('everything')).status, 400)
  const on = await setLevel('look')
  assert.equal(on.json().level, 'look')
  assert.deepEqual(on.json().setup, initial.setup)
  assert.match(key(), /^[\w-]{43}$/)
  assert.ok(!on.text.includes(key()) && !(await call('/api/agent-access')).text.includes(key()))
  if (process.platform !== 'win32') {
    assert.equal(statSync(path.join(path.dirname(config.database), 'agent.json')).mode & 0o777, 0o600)
  }
  const first = key()
  await setLevel('train')
  assert.equal(key(), first)
})

test('the key is needed, and browsers and foreign hosts are refused', async () => {
  await setLevel('look')
  assert.equal((await call('/api/agent/projects')).status, 401)
  assert.equal((await agent('projects', { authorization: `Bearer ${'x'.repeat(43)}` })).status, 401)
  assert.equal((await agent('projects', { authorization: key() })).status, 401)
  assert.equal((await agent('projects', own())).status, 403)
  for (const site of ['same-origin', 'none', 'cross-site']) {
    assert.equal((await agent('projects', { 'sec-fetch-site': site })).status, 403, site)
  }
  assert.equal((await agent('projects', { host: `attacker.example:${port}` })).status, 403)
  assert.equal((await call('/api/agent/projects', { method: 'POST', headers: { authorization: `Bearer ${key()}` } })).status, 405)
  assert.equal((await agent('projects')).status, 200)
})

test('a damaged agent.json turns access off', async () => {
  await setLevel('look')
  const file = path.join(path.dirname(config.database), 'agent.json')
  const old = key()
  for (const text of ['{', '{"level":"look"}', '{"level":"all","key":"x"}']) {
    writeFileSync(file, text)
    assert.equal((await call('/api/agent-access')).json().level, 'off', text)
    assert.equal((await call('/api/agent/projects', { headers: { authorization: `Bearer ${old}` } })).status, 403)
  }
  await setLevel('look')
  assert.notEqual(key(), old)
})

test('projects, datasets and models, with no paths or descriptions', { skip: !python }, async () => {
  await setLevel('look')
  const list = await agent('projects?search=FIEL')
  assert.equal(list.json().projects.length, 1)
  assert.equal(list.json().projects[0].folderCount, 2)
  assert.deepEqual((await agent('projects?search=nothing')).json(), { projects: [] })

  // Only the first folder is remembered, so only that one can be counted.
  const query = new URLSearchParams({ path: photos, project, directory: 'counted' })
  assert.equal((await call(`/api/project-images/choose?${query}`, { method: 'POST', headers: own() })).status, 200)
  const one = await agent(`projects/${project}`)
  assert.deepEqual(one.json().folders, [
    { name: 'My Photos', images: 7, reviewed: 3, needsCheck: 1, reason: null },
    { name: 'Field Work', images: null, reviewed: null, needsCheck: null, reason: 'Open this folder once in the Annotation tab.' },
  ])
  assert.deepEqual(one.json().totals, { images: 7, reviewed: 3, needsCheck: 1, foldersNotCounted: 1 })
  assert.deepEqual(one.json().models, [{ id: 'leaf', name: 'Leaf finder' }])

  const data = await agent('datasets')
  assert.deepEqual(data.json().datasets[0].images, { train: 3, val: 1, test: 0 })
  assert.equal(data.json().datasets[0].trainable, true)

  const models = await agent('models')
  assert.deepEqual(models.json().models.map((m: any) => [m.id, m.trainable]).sort(), [['leaf', true], ['sorter', false]])

  for (const reply of [list, one, data, models]) assertPrivate(reply.text)
  for (const url of ['projects/nope', 'datasets?project=nope', 'runs?project=nope', `runs/nope?project=${project}`, 'runs/nope', 'nothing', 'projects/a/b']) {
    const reply = await agent(url)
    assert.equal(reply.status, 404, url)
    assertPrivate(reply.text)
  }
})

test('redaction copes with spaces and Windows separators', () => {
  const folders: [string, string][] = [['C:\\Users\\Jo Smith', '<home>'], ['C:\\Users\\Jo Smith\\My Sets\\v1', '<dataset>'], ['/srv/app root', '<app>']]
  assert.equal(redact('at C:\\Users\\Jo Smith\\My Sets\\v1\\data.yaml', folders), 'at <dataset>\\data.yaml')
  assert.equal(redact('at c:/users/jo smith/x.txt', folders), 'at <home>/x.txt')
  assert.equal(redact('{"p": "C:\\\\Users\\\\Jo Smith\\\\x"}', folders), '{"p": "<home>\\\\x"}')
  assert.equal(redact('in /srv/app root/vision and /srv/app rootless/y', folders), 'in <app>/vision and <path>/y')
  assert.equal(redact('D:\\Other Disk\\Deep Folder\\file.py failed', []), '<path>/file.py failed')
  assert.equal(redact('\\\\server\\share name\\file.py', []), '<path>/file.py')
  assert.equal(redact("labels\\val\\a b.txt: bad", []), "labels\\val\\<file>: bad")
  assert.equal(redact('path=</srv/secret dir/x> file:///opt/a b/c.py', []), 'path=<<path>/x> file:<path>/c.py')
  assert.equal(redact("in '/mnt/it's here/x.yaml' and runs/detect/train", []), "in '<path>/x.yaml' and runs/detect/train")
  assert.equal(redact('ann ran channels', [], [], 'ann'), '<user> ran channels')
  assert.equal(redact('see https://docs.example.com/a/b at 3/10, 2.1it/s', []), 'see https://docs.example.com/a/b at 3/10, 2.1it/s')
})

describe('training runs and the MCP program', { skip: !python }, () => {
  let run = ''
  before(async () => {
    const [dataset] = (await call(`/api/projects/${project}/exports`)).json()
    const started = await call(`/api/training/runs?project=${project}`, {
      method: 'POST', headers: own(),
      body: { exportId: dataset.id, modelId: 'leaf', epochs: 2, imageSize: 640, batch: 4, device: 'auto', seed: 0 },
    })
    assert.equal(started.status, 201, started.text)
    run = started.json().id
    const status = path.join(path.dirname(config.database), 'runs', run, 'status.json')
    for (let i = 0; i < 400 && !existsSync(status); i++) await sleep(25)
    await setLevel('look')
  })

  test('a run is listed and read, with its output cleaned', async () => {
    const list = await agent('runs')
    assert.equal(list.json().runs[0].state, 'failed')
    assert.equal(list.json().runs[0].bestMap5095, 0.4)
    const plain = await agent(`runs/${run}?project=${project}`)
    assert.equal(plain.json().log, undefined)
    assert.equal(plain.json().error, 'Could not read <dataset>/data.yaml')
    const logged = await agent(`runs/${run}?project=${project}&log=1`)
    assert.equal(logged.json().log.length, 40)
    const text = logged.json().log.join('\n')
    assert.match(text, /dataset <dataset>\/images\/train\/<file>/)
    assert.match(text, /run <run>\/train/)
    assert.match(text, /home <home>/)
    for (const reply of [list, plain]) assertPrivate(reply.text)
    // Subfolders of a known folder stay, after its placeholder.
    assert.ok(!logged.text.includes(homedir()) && !logged.text.includes(base) && !logged.text.includes('holiday'))
  })

  async function connect(serverPort = port) {
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [path.join(import.meta.dirname, '..', 'src', 'mcp', 'index.ts')],
      env: { ...getDefaultEnvironment(), SCOPE_ROOT: root, SCOPE_PORT: String(serverPort) },
    }))
    return client
  }
  const calls = () => [
    ['list_projects', {}], ['get_project', { projectId: project }], ['list_datasets', {}], ['list_models', {}],
    ['list_training_runs', {}], ['get_training_run', { projectId: project, runId: run, includeLog: true }],
  ] as const
  const textOf = (result: any) => result.content[0].text as string

  test('the MCP program answers all six tools, read-only', async () => {
    const client = await connect()
    try {
      const { tools } = await client.listTools()
      assert.deepEqual(tools.map((tool) => tool.name).sort(), calls().map(([name]) => name).sort())
      assert.ok(tools.every((tool) => tool.annotations?.readOnlyHint && tool.outputSchema))
      for (const [name, args] of calls()) {
        const result = await client.callTool({ name, arguments: args })
        assert.ok(!result.isError, `${name}: ${textOf(result)}`)
        assert.ok(result.structuredContent)
      }
      const unknown = await client.callTool({ name: 'get_project', arguments: { projectId: 'nope' } })
      assert.equal(unknown.isError, true)
      assert.equal(textOf(unknown), 'This project no longer exists.')

      await setLevel('off')
      for (const [name, args] of calls()) {
        const result = await client.callTool({ name, arguments: args })
        assert.equal(result.isError, true, name)
        assert.match(textOf(result), /Agent access is off/)
      }
    } finally {
      await setLevel('look')
      await client.close()
    }
  })

  test('says how to start the server when it is not running', async () => {
    // A port that was free a moment ago.
    const other = await startServer(config)
    await other.close()
    const client = await connect(other.port)
    try {
      for (const [name, args] of calls()) {
        const result = await client.callTool({ name, arguments: args })
        assert.equal(result.isError, true, name)
        assert.match(textOf(result), /not answering.*corepack pnpm start/)
      }
    } finally {
      await client.close()
    }
  })
})

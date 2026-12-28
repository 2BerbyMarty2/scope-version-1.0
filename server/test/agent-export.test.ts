import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, realpath, rename, rm, symlink } from 'node:fs/promises'
import { createServer, request, type OutgoingHttpHeaders } from 'node:http'
import { homedir, tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/client'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { agentDatasetCheck, exportProposalRequest } from '@scope/shared/agentSchema'
import type { ImageSource } from '@scope/shared/annotationSchema'
import { agentAccess } from '../src/AgentAccess.ts'
import { loadConfig } from '../src/config.ts'
import { exportProposals, PROPOSAL_LIMIT } from '../src/ExportProposals.ts'
import { projectImages } from '../src/ProjectImages.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { pythonCandidates } from '../src/process.ts'
import { agentRoutes } from '../src/routes/agent.ts'
import { projectImageRoutes } from '../src/routes/project-images.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file

test('proposals expire, are few, and one per project', () => {
  let now = 0
  const proposals = exportProposals(() => now)
  const settings = exportProposalRequest.parse({})
  const first = proposals.add('a', settings)
  const second = proposals.add('a', settings)
  assert.deepEqual(proposals.list('a').map((entry) => entry.id), [second.id])
  proposals.remove(second.id, 'another project')
  assert.equal(proposals.list('a').length, 1)
  assert.notEqual(first.id, second.id)
  for (let i = 0; i < PROPOSAL_LIMIT; i++) proposals.add(`p${i}`, settings)
  assert.equal(proposals.list('a').length, 0)
  assert.equal(proposals.list('p0').length, 1)
  now = 30 * 60_000
  assert.equal(proposals.list('p0').length, 0)
})

test('proposal settings are checked strictly', () => {
  assert.deepEqual(exportProposalRequest.parse({}), {
    format: 'yolo-detect', split: { train: 80, val: 20, test: 0 }, seed: 0, keepFrames: false, skipProblems: false, recipe: null,
  })
  for (const bad of [
    { destination: '/tmp/x' }, { sources: [] }, { start: true },
    { split: { train: 80, val: 20, test: 0, path: 'x' } }, { split: { train: 90, val: 20, test: 0 } },
    { split: { train: 100, val: 0, test: 0 } }, { seed: -1 }, { seed: 1.5 }, { format: 'csv' },
    { recipe: { id: 'r', revision: 1, path: 'x' } }, { keepFrames: 'yes' },
  ]) assert.equal(exportProposalRequest.safeParse(bad).success, false, JSON.stringify(bad))
})

test('an agent checks a dataset and proposes an export, and only the app starts it', {
  skip: !existsSync(python) && 'Requires the workspace Python environment with Pillow', timeout: 120_000,
}, async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope agent export-')))
  const [photos, never, moved, out] = ['My Photos', 'never opened', 'moved away', 'out'].map((name) => path.join(base, name))
  for (const folder of [photos, never, moved, out]) await mkdir(folder)
  execFileSync(python, ['-c', `
from PIL import Image
import sys
for i in range(4):
    Image.new("RGB", (64, 64), (i * 60, 0, 0)).save(f"{sys.argv[1]}/holiday {i}.png")
`, photos])
  const config = loadConfig({ SCOPE_PROJECT_DB: path.join(base, 'projects.sqlite') })
  const db = new ProjectRepository(config.database)
  const read = projectImages(root)
  const project = db.create({ name: 'Leaves', modelIds: [], directories: [
    { id: 'in', path: photos, access: 'read' }, { id: 'never', path: never, access: 'read' },
    { id: 'moved', path: moved, access: 'read' }, { id: 'out', path: out, access: 'write' },
  ] })
  const classes = [{ id: 'leaf', name: 'leaf', color: '#3987e5' }]
  // Three reviewed: two with a box and one empty. The third's file is then removed, and one stays unreviewed.
  for (const i of [0, 1, 2]) {
    const name = `holiday ${i}.png`
    const source = await read('inspect', photos, name) as ImageSource
    db.saveAnnotations({ projectId: project.id, directoryId: 'in', directoryPath: photos, name }, source, {
      revision: i, fingerprint: source.fingerprint, classes,
      boxes: i === 1 ? [] : [{ id: 'b', classId: 'leaf', x: 0.1, y: 0.2, width: 0.4, height: 0.3 }],
    })
  }
  await rm(path.join(photos, 'holiday 2.png'))
  db.rememberFolder({ projectId: project.id, directoryId: 'in', directoryPath: photos }, photos)
  db.rememberFolder({ projectId: project.id, directoryId: 'moved', directoryPath: moved }, moved)
  // Now a link that leads somewhere else: it needs the picker again.
  await rename(moved, path.join(base, 'elsewhere'))
  await symlink(photos, moved)
  const empty = db.create({ name: 'Bare', modelIds: [], directories: [{ id: 'never', path: never, access: 'read' }] })

  const proposals = exportProposals()
  // The pickers are stand-ins: no dialog is opened.
  const app = projectImageRoutes(root, config.database, async (operation, ...rest) =>
    operation === 'choose' ? photos : operation === 'destination' ? out : read(operation, ...rest), proposals)
  const agents = agentRoutes(config, { runs: {} as never, runsDir: path.join(base, 'runs') }, proposals)
  const server = createServer((req, res) => app.handler(req, res, () => agents.handler(req, res, () => { res.statusCode = 404; res.end() })))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  const send = (url: string, { method = 'GET', body, headers = {} }: { method?: string; body?: unknown; headers?: OutgoingHttpHeaders } = {}) =>
    new Promise<{ status: number; text: string; json: any }>((done, fail) => {
      const text = body === undefined ? '' : JSON.stringify(body)
      request({ port, host: '127.0.0.1', path: `/api/${url}`, method, agent: false, headers: {
        ...(body !== undefined && { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) }), ...headers,
      } }, (res) => {
        let reply = ''
        res.on('data', (chunk) => { reply += chunk })
        res.on('end', () => done({ status: res.statusCode!, text: reply, json: JSON.parse(reply) }))
      }).on('error', fail).end(text)
    })
  const access = agentAccess(config.database)
  const key = () => JSON.parse(readFileSync(path.join(base, 'agent.json'), 'utf8')).key as string
  const agent = (url: string, body?: unknown) =>
    send(`agent/${url}`, { method: body === undefined ? 'GET' : 'POST', body, headers: { authorization: `Bearer ${key()}` } })
  const own = { origin: `http://127.0.0.1:${port}` }
  const assertPrivate = (text: string) => {
    for (const secret of [base, homedir(), root, 'holiday', 'My Photos', 'never opened', 'moved away', '.png']) {
      assert.ok(!text.includes(secret), `${secret} in ${text}`)
    }
  }
  const check = `projects/${project.id}/dataset-check`
  const propose = `projects/${project.id}/export-proposals`
  const waiting = async () => (await send(`exports/proposals?project=${project.id}`)).json
  let client: Client | undefined
  try {
    access.setLevel('off')
    assert.equal((await agent(check)).status, 403)
    assert.equal((await agent(propose, {})).status, 403)

    access.setLevel('look')
    const counted = await agent(check)
    assert.equal(counted.status, 200, counted.text)
    assert.deepEqual(agentDatasetCheck.strict().parse(counted.json), {
      projectId: project.id, projectName: 'Leaves', labeled: 1, empty: 1, unreviewed: 1, problemCount: 1,
      classes: [{ name: 'leaf', images: 1, boxes: 1 }],
      folders: { counted: 1, notRemembered: 2, notCounted: 0 }, message: counted.json.message,
    })
    assert.match(counted.json.message, /2 folder.*not remembered/)
    assertPrivate(counted.text)
    const bare = await agent(`projects/${empty.id}/dataset-check`)
    assert.deepEqual([bare.json.labeled, bare.json.empty, bare.json.classes, bare.json.folders.notRemembered], [null, null, null, 1])
    assert.equal((await agent('projects/nope/dataset-check')).status, 404)

    const refused = await agent(propose, {})
    assert.equal(refused.status, 403)
    assert.match(refused.json.error, /Look only.*Look and train/)
    assert.deepEqual(await waiting(), [])

    access.setLevel('train')
    for (const bad of [{ destination: out }, { seed: -1 }, { [photos]: 1 }]) {
      const reply = await agent(propose, bad)
      assert.equal(reply.status, 400, reply.text)
      assertPrivate(reply.text)
    }
    assert.equal((await agent(propose, { recipe: { id: 'nope', revision: 1 } })).status, 409)
    assert.equal((await agent('projects/nope/export-proposals', {})).status, 404)
    const proposed = await agent(propose, { seed: 7, format: 'coco-detect', skipProblems: true })
    assert.equal(proposed.status, 200, proposed.text)
    assertPrivate(proposed.text)
    assert.deepEqual([proposed.json.settings.seed, proposed.json.settings.format], [7, 'coco-detect'])
    assert.deepEqual(await readdir(out), [], 'proposing writes nothing')

    // Only the app's own page lists and dismisses.
    assert.equal((await send(`exports/proposals?project=${project.id}`, { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)
    const dismiss = `exports/proposals/${proposed.json.id}?project=${project.id}`
    assert.equal((await send(dismiss, { method: 'DELETE' })).status, 403)
    assert.equal((await send(dismiss, { method: 'DELETE', headers: { origin: 'http://attacker.example' } })).status, 403)
    assert.equal((await waiting()).length, 1)
    assert.equal((await send(dismiss, { method: 'DELETE', headers: own })).status, 200)
    assert.deepEqual(await waiting(), [])

    // The MCP program, then the app accepting what it proposed.
    client = new Client({ name: 'test', version: '1' })
    await client.connect(new StdioClientTransport({
      command: process.execPath, args: [path.join(import.meta.dirname, '..', 'src', 'mcp', 'index.ts')],
      env: { ...getDefaultEnvironment(), SCOPE_PROJECT_DB: config.database, SCOPE_PORT: String(port) },
    }))
    const looked = await client.callTool({ name: 'check_dataset', arguments: { projectId: project.id } })
    assert.ok(!looked.isError, JSON.stringify(looked.content))
    const extra = await client.callTool({ name: 'propose_dataset_export', arguments: { projectId: project.id, destination: out } })
    assert.equal(extra.isError, true)
    const made = await client.callTool({ name: 'propose_dataset_export', arguments: { projectId: project.id, skipProblems: true } })
    assert.ok(!made.isError, JSON.stringify(made.content))
    assertPrivate(JSON.stringify([looked, made]))
    const [proposal] = await waiting()
    assert.equal(proposal.id, (made.structuredContent as any).id)

    const page = { headers: own, method: 'POST' }
    const { grant } = (await send(`project-images/choose?${new URLSearchParams({ path: photos })}`, { ...page, body: {} })).json
    const destination = { grant: (await send('project-images/choose-destination', { ...page, body: {} })).json.grant }
    const input = { project: project.id, sources: [{ directory: 'in', grant }], destination, ...proposal.settings, proposal: proposal.id }
    // A start that is refused leaves the proposal.
    assert.equal((await send('exports/jobs', { ...page, body: { ...input, destination: { grant: 'nope' } } })).status, 403)
    assert.equal((await waiting()).length, 1)
    const started = await send('exports/jobs', { ...page, body: input })
    assert.equal(started.status, 202, started.text)
    assert.deepEqual(await waiting(), [])
    let job = started.json
    while (!job.finishedAt) {
      await sleep(20)
      job = (await send(`exports/jobs/${job.id}`)).json
    }
    assert.equal(job.state, 'completed', job.error)
  } finally {
    await client?.close()
    server.close()
    await app.close()
    agents.close()
    db.close()
    await rm(base, { recursive: true, force: true })
  }
})

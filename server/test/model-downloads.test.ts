import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { modelDownloads, type DownloadOptions, type Fetch } from '../src/ModelDownloads.ts'

const base = await mkdtemp(path.join(tmpdir(), 'scope-downloads-'))
after(() => rm(base, { recursive: true, force: true }))

const RELEASE = 'https://github.com/ultralytics/assets/releases/download/v1/'
const weights = Buffer.from('pretend these are weights'.repeat(20))
const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')
const reply = (body: Buffer | ReadableStream = weights) => new Response(body as ConstructorParameters<typeof Response>[0], { status: 200 })
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } })

let count = 0
function setup(fetch: Fetch = async () => reply(), options: DownloadOptions = {}) {
  const root = path.join(base, String(++count))
  mkdirSync(path.join(root, 'model-info'), { recursive: true })
  const catalog = (id: string, download?: object | null) => writeFileSync(path.join(root, 'model-info', `${id}.json`), JSON.stringify({
    id, ...(download === null ? {} : { download: { url: `${RELEASE}${id}.pt`, bytes: weights.length, sha256: sha256(weights), ...download } }),
  }))
  catalog('one')
  catalog('two')
  const downloads = modelDownloads(root, { fetch, freeBytes: async () => 1e12, ...options })
  const models = path.join(root, 'models')
  const state = (id = 'one') => downloads.list().find((entry) => entry.modelId === id)!
  const finish = async (id = 'one') => {
    downloads.start({ modelId: id })
    await downloads.idle()
    return state(id)
  }
  const listing = () => existsSync(models) ? readdirSync(models).sort() : []
  return { root, models, downloads, catalog, state, finish, listing }
}

// A body that sends a first piece and then waits to be told how to go on.
function held() {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start: (c) => { controller = c; c.enqueue(weights.subarray(0, 10)) } })
  return { body, rest: () => { controller.enqueue(weights.subarray(10)); controller.close() } }
}
const until = async (check: () => boolean) => {
  for (let i = 0; i < 200 && !check(); i++) await sleep(5)
  assert.ok(check())
}

test('a download is checked and published, through https redirects', async () => {
  const asked: string[] = []
  const t = setup(async (url, init) => {
    assert.equal(init.redirect, 'manual')
    asked.push(url)
    return asked.length === 1 ? redirect('https://objects.example/file?x=1') : reply()
  })
  const done = await t.finish()
  assert.deepEqual(done, { modelId: 'one', state: 'complete', received: weights.length, total: weights.length, error: null })
  assert.deepEqual(asked, [`${RELEASE}one.pt`, 'https://objects.example/file?x=1'])
  assert.deepEqual(t.listing(), ['one'])
  assert.deepEqual(readFileSync(path.join(t.models, 'one', 'one.pt')), weights)
})

for (const [what, fetch, message] of [
  ['a redirect to http', async () => redirect('http://objects.example/file'), /not secure/],
  ['endless redirects', async () => redirect('https://objects.example/file'), /too many/],
  ['an error status', async () => new Response('no', { status: 404 }), /status 404/],
  ['too many bytes', async () => reply(Buffer.concat([weights, Buffer.from('x')])), /larger than expected/],
  ['too few bytes', async () => reply(weights.subarray(1)), /ended before/],
  ['other content', async () => reply(Buffer.alloc(weights.length)), /checksum/],
  ['no network', async () => { throw new TypeError('fetch failed') }, /internet/],
] as [string, Fetch, RegExp][]) {
  test(`${what} fails and leaves nothing behind`, async () => {
    const t = setup(fetch)
    const done = await t.finish()
    assert.equal(done.state, 'failed')
    assert.match(done.error!, message)
    assert.deepEqual(t.listing(), [])
  })
}

test('too little disk space stops the download before anything is fetched', async () => {
  let asked = 0
  const t = setup(async () => { asked++; return reply() }, { freeBytes: async () => 10 })
  assert.match((await t.finish()).error!, /disk space/)
  assert.equal(asked, 0)
  assert.deepEqual(t.listing(), [])
})

test('a download that stops sending data fails', async () => {
  const t = setup(async () => reply(held().body), { stallMs: 30 })
  const done = await t.finish()
  assert.equal(done.state, 'failed')
  assert.match(done.error!, /stopped receiving/)
  assert.deepEqual(t.listing(), [])
})

test('one at a time, the rest wait; both kinds can be cancelled', async () => {
  const first = held()
  let asked = 0
  const t = setup(async () => ++asked === 1 ? reply(first.body) : reply())
  t.downloads.start({ modelId: 'one' })
  assert.equal(t.downloads.start({ modelId: 'two' }).state, 'queued')
  assert.equal(t.downloads.start({ modelId: 'two' }).state, 'queued')
  await until(() => t.state().received === 10)
  assert.equal(asked, 1)
  assert.ok(t.downloads.busy('two'))
  assert.equal(t.downloads.cancel('two').state, 'cancelled')
  assert.equal(t.downloads.cancel('one').state, 'cancelled')
  await t.downloads.idle()
  assert.equal(asked, 1)
  assert.equal(t.state().state, 'cancelled')
  assert.deepEqual(t.listing(), [])
  assert.throws(() => t.downloads.cancel('one'), { status: 409 })
  // It can be started again.
  assert.equal((await t.finish()).state, 'complete')
})

test('the next one starts when the first is done', async () => {
  const t = setup()
  t.downloads.start({ modelId: 'one' })
  t.downloads.start({ modelId: 'two' })
  await t.downloads.idle()
  assert.deepEqual(t.downloads.list().map((entry) => entry.state), ['complete', 'complete'])
  assert.deepEqual(t.listing(), ['one', 'two'])
})

test('a folder keeps its model.json, and weights are never replaced', async () => {
  const t = setup()
  mkdirSync(path.join(t.models, 'one'), { recursive: true })
  writeFileSync(path.join(t.models, 'one', 'model.json'), 'mine')
  assert.equal((await t.finish()).state, 'complete')
  assert.equal(readFileSync(path.join(t.models, 'one', 'model.json'), 'utf8'), 'mine')
  assert.throws(() => t.downloads.start({ modelId: 'one' }), { status: 409 })

  // Weights that appear while it downloads are kept.
  const second = held()
  const u = setup(async () => reply(second.body))
  u.downloads.start({ modelId: 'one' })
  await until(() => u.state().received === 10)
  mkdirSync(path.join(u.models, 'one'))
  writeFileSync(path.join(u.models, 'one', 'one.pt'), 'mine')
  second.rest()
  await u.downloads.idle()
  assert.equal(u.state().state, 'failed')
  assert.equal(readFileSync(path.join(u.models, 'one', 'one.pt'), 'utf8'), 'mine')
  assert.deepEqual(u.listing(), ['one'])
})

test('only a catalog model with a trusted source can be asked for', () => {
  const t = setup()
  for (const bad of ['../one', 'a/b', '.hidden', 'One', '']) assert.throws(() => t.downloads.start({ modelId: bad }), { status: 400 }, bad)
  assert.throws(() => t.downloads.start({ modelId: 'other' }), { status: 404 })
  t.catalog('none', null)
  t.catalog('elsewhere', { url: 'https://example.com/elsewhere.pt' })
  t.catalog('short', { sha256: 'abc' })
  t.catalog('dots', { url: `${RELEASE}.hidden.pt` })
  for (const id of ['none', 'elsewhere', 'short', 'dots']) assert.throws(() => t.downloads.start({ modelId: id }), { status: 409 }, id)
  assert.deepEqual(t.downloads.list(), [])
})

test('a model folder that is a link is left alone', () => {
  const t = setup()
  const outside = path.join(t.root, 'outside')
  mkdirSync(outside)
  mkdirSync(t.models)
  symlinkSync(outside, path.join(t.models, 'one'))
  assert.throws(() => t.downloads.start({ modelId: 'one' }), { status: 403 })
  assert.deepEqual(readdirSync(outside), [])
})

test('what a stopped server left behind is removed, and nothing else', () => {
  const t = setup()
  const names = ['.download-999999-a', '.import-999999-b', `.download-${process.pid}-c`, '.publish-d', 'one']
  for (const name of names) mkdirSync(path.join(t.models, name), { recursive: true })
  t.downloads.cleanUp()
  assert.deepEqual(t.listing(), [`.download-${process.pid}-c`, '.publish-d', 'one'])
})

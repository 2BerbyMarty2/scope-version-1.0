import assert from 'node:assert/strict'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { createServer, request } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isFullPath, normalizePath, pathKey } from '@scope/shared/directories'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { projectImageRoutes } from '../src/routes/project-images.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))

test('picks directories and save destinations, and remembers only what the picker confirmed', async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-pick-')))
  const database = path.join(base, 'projects.sqlite')
  const photos = path.join(base, 'photos')
  const typed = path.join(base, 'typed')
  await mkdir(photos)
  await mkdir(typed)

  // Stands in for the system picker: no dialog is opened.
  const calls: [string, string][] = []
  let answer: () => Promise<string | null> = async () => photos
  const routes = projectImageRoutes(root, database, async (operation, start = '') => {
    calls.push([operation, start])
    return answer()
  })
  const server = createServer((req, res) => routes.handler(req, res, () => { res.statusCode = 404; res.end() }))
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as { port: number }
  const origin = `http://127.0.0.1:${port}`
  const send = (url: string, headers: Record<string, string> = { origin }, method = 'POST') =>
    new Promise<{ status: number; body: any }>((done, fail) => {
      request({ port, host: '127.0.0.1', path: `/api/project-images/${url}`, method, headers }, (res) => {
        let text = ''
        res.on('data', (chunk) => { text += chunk })
        res.on('end', () => done({ status: res.statusCode!, body: JSON.parse(text) }))
      }).on('error', fail).end()
    })
  const db = new ProjectRepository(database)
  try {
    for (const operation of ['pick-directory', 'choose-destination']) {
      assert.equal((await send(operation, {})).status, 403)
      assert.equal((await send(operation, { origin: 'http://example.com' })).status, 403)
      assert.equal((await send(operation, { origin }, 'GET')).status, 405)
    }
    assert.equal(calls.length, 0)

    // One picker at a time.
    let finish!: (value: string | null) => void
    answer = () => new Promise((done) => { finish = done })
    const first = send('pick-directory?start=~%2Fphotos')
    while (!calls.length) await new Promise((done) => setTimeout(done, 5))
    assert.equal((await send('choose-destination')).status, 409)
    finish(null)
    assert.deepEqual(await first, { status: 200, body: { cancelled: true } })
    assert.deepEqual(calls, [['pick', '~/photos']])

    answer = async () => photos
    const chosen = (await send('pick-directory')).body.path as string
    assert.equal(isFullPath(normalizePath(chosen)), true)
    assert.equal(pathKey(chosen), pathKey(`${photos}/`))

    const project = db.create({ name: 'Leaves', modelIds: [], directories: [
      { id: 'in', path: photos, access: 'read' }, { id: 'typed', path: typed, access: 'read' },
    ] })
    const restore = (directory: string) => send(`restore?project=${project.id}&directory=${directory}`)
    assert.deepEqual((await restore('typed')).body, {})
    assert.equal(typeof (await restore('in')).body.grant, 'string')
    assert.deepEqual(db.rememberedFolders(project.id), ['in'])

    // Forgetting also forgets that it was picked.
    await send('pick-directory')
    await send(`remembered?project=${project.id}&directory=in`, { origin }, 'DELETE')
    assert.deepEqual((await restore('in')).body, {})

    // A save grant gives no read access.
    const saving = (await send('choose-destination?start=' + encodeURIComponent(typed))).body
    assert.equal(saving.path, photos)
    assert.deepEqual(calls.at(-1), ['destination', typed])
    assert.equal((await send(`list?grant=${saving.grant}`, {}, 'GET')).status, 403)
    answer = async () => null
    assert.deepEqual((await send('choose-destination')).body, { cancelled: true })
  } finally {
    server.closeAllConnections()
    server.close()
    await routes.close()
    db.close()
    await rm(base, { recursive: true, force: true })
  }
})

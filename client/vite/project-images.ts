import { randomUUID } from 'node:crypto'
import { basename, dirname } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { ImageRequestError, projectImages } from '../../server/src/ProjectImages.ts'
import { datasetExport } from '../../server/src/DatasetExport.ts'
import { imagePreview } from '../../server/src/ImagePreview.ts'
import { modelInference } from '../../server/src/ModelInference.ts'
import { ProjectError, ProjectRepository } from '../../server/src/ProjectRepository.ts'
import type { ImageSource } from '../src/data/annotationSchema'
import { readJson } from './projects'
import { isOwnPage, sendJson } from './system-info'

export function projectImageRoutes(projectRoot: string, databasePath: string): Plugin {
  const read = projectImages(projectRoot)
  const preview = imagePreview(projectRoot)
  const dataset = datasetExport(projectRoot)
  const predict = modelInference(projectRoot)
  let predicting = false
  let exporting = false
  let activePreviews = 0
  const grants = new Map<string, { root: string; path: string }>()
  let repository: ProjectRepository | undefined
  let choosing = false
  let activeReads = 0

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ImageRequestError(403, 'Open the app on this computer to access images.')
    const operation = url.pathname.slice('/api/project-images/'.length)
    if (operation === 'choose') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to open the folder picker.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Open the folder picker from the app.')
      }
      const path = url.searchParams.get('path')
      if (!path || path.length > 4096 || path.includes('\0')) throw new ImageRequestError(400, 'Assign a valid directory first.')
      if (choosing) throw new ImageRequestError(409, 'A folder picker is already open.')
      choosing = true
      try {
        const root = await read('choose', path) as string
        if (res.destroyed) return
        if (grants.size >= 128) grants.delete(grants.keys().next().value!)
        const grant = randomUUID()
        grants.set(grant, { root, path })
        sendJson(res, 200, { grant })
      } finally {
        choosing = false
      }
      return
    }

    const grant = url.searchParams.get('grant') ?? ''
    if (operation === 'grant' && req.method === 'DELETE') {
      grants.delete(grant)
      return sendJson(res, 200, {})
    }

    if (operation === 'annotations') {
      if (req.method !== 'GET' && req.method !== 'PUT') throw new ImageRequestError(405, 'Use GET or PUT for annotations.')
      if (req.method === 'PUT' && req.headers.origin !== `http://${req.headers.host}` &&
        req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Save annotations from the app.')
      }
      const folder = grants.get(grant)
      if (!folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      const name = url.searchParams.get('name') ?? ''
      if (!name || name.includes('\0') || name.length > 1024) throw new ImageRequestError(400, 'Invalid image name.')
      const identity = {
        projectId: url.searchParams.get('project') ?? '',
        directoryId: url.searchParams.get('directory') ?? '',
        directoryPath: folder.path,
        name,
      }
      if (activeReads >= 12) throw new ImageRequestError(503, 'Too many images are loading. Try again.')
      activeReads++
      try {
        const input = req.method === 'PUT' ? await readJson(req) : undefined
        const source = await read('inspect', folder.root, name) as ImageSource
        if (res.destroyed || !grants.has(grant)) throw new ImageRequestError(403, 'The directory is no longer open.')
        repository ??= new ProjectRepository(databasePath)
        const value = req.method === 'PUT'
          ? repository.saveAnnotations(identity, source, input)
          : repository.annotations(identity, source)
        return sendJson(res, 200, value)
      } finally {
        activeReads--
      }
    }

    if (operation === 'reveal-export') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to show an export.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Show exports from the app.')
      }
      // The path comes from the export's own record, never from the page.
      repository ??= new ProjectRepository(databasePath)
      const saved = repository.exports(url.searchParams.get('project') ?? '').find((entry) => entry.id === url.searchParams.get('export'))
      if (!saved?.present) throw new ImageRequestError(404, 'This export is no longer where it was saved.')
      await read('reveal', dirname(saved.path), basename(saved.path))
      return sendJson(res, 200, {})
    }

    if (operation === 'dataset-check' || operation === 'dataset-export') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to export a dataset.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Export datasets from the app.')
      }
      const input = await readJson(req)
      repository ??= new ProjectRepository(databasePath)
      const db = repository
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      if (operation === 'dataset-check') {
        // Files moved or renamed since the last visit get their labels back first, as opening the folder does.
        for (const source of Array.isArray(input?.sources) ? input.sources.slice(0, 50) : []) {
          const folder = grants.get(source?.grant)
          if (!folder) continue
          const identity = { projectId: String(input.project), directoryId: String(source.directory), directoryPath: folder.path }
          const { moved } = await read('list', folder.root, '0', 'read', '', { reviews: db.imageReviews(identity) }) as { moved: [number, string][] }
          db.reconnect(identity, moved)
        }
        const value = await dataset.check(db, input, (id) => grants.get(id), dropped.signal)
        if (!res.destroyed) sendJson(res, 200, value)
        return
      }
      if (exporting) throw new ImageRequestError(409, 'Another export is running. Wait for it to finish.')
      const start = dataset.prepare(db, input, (id) => grants.get(id))
      exporting = true
      // One JSON object per line: progress while it works, then the result or an error. Closing the page
      // drops the request, which stops the program and removes the unfinished folder.
      res.setHeader('Content-Type', 'application/x-ndjson')
      res.setHeader('Cache-Control', 'no-store')
      const send = (line: object) => { if (!res.destroyed) res.write(JSON.stringify(line) + '\n') }
      try {
        send({ result: await start((progress) => send({ progress }), dropped.signal) })
      } catch (error) {
        send({ error: error instanceof ImageRequestError ? error.message : 'The export failed.' })
      } finally {
        exporting = false
        res.end()
      }
      return
    }

    if (operation === 'preview') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to preview preprocessing steps.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Preview preprocessing steps from the app.')
      }
      const folder = grants.get(grant)
      if (!folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      const name = url.searchParams.get('name') ?? ''
      const fingerprint = url.searchParams.get('fingerprint') ?? ''
      if (!name || name.includes('\0') || name.length > 1024 || !/^[a-f0-9]{64}$/.test(fingerprint)) {
        throw new ImageRequestError(400, 'Invalid image request.')
      }
      const steps = await readJson(req)
      // An edit replaces the run before it: the page drops that request, which stops its program.
      if (activePreviews >= 4) throw new ImageRequestError(503, 'Too many previews are running. Try again.')
      activePreviews++
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      try {
        const value = await preview(folder.root, name, fingerprint, steps, dropped.signal)
        if (res.destroyed) return
        if (!grants.has(grant)) throw new ImageRequestError(403, 'The directory is no longer open.')
        return sendJson(res, 200, value)
      } finally {
        activePreviews--
      }
    }

    if (operation === 'predict') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to run a model.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Run models from the app.')
      }
      const folder = grants.get(grant)
      if (!folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      const name = url.searchParams.get('name') ?? ''
      const fingerprint = url.searchParams.get('fingerprint') ?? ''
      if (!name || name.includes('\0') || name.length > 1024 || !/^[a-f0-9]{64}$/.test(fingerprint)) {
        throw new ImageRequestError(400, 'Invalid image request.')
      }
      const input = await readJson(req)
      if (predicting) throw new ImageRequestError(503, 'A model is already running. Try again in a moment.')
      predicting = true
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      try {
        const value = await predict(folder.root, name, fingerprint, input, dropped.signal)
        if (res.destroyed) return
        if (!grants.has(grant)) throw new ImageRequestError(403, 'The directory is no longer open.')
        return sendJson(res, 200, value)
      } finally {
        predicting = false
      }
    }

    if (req.method !== 'GET') throw new ImageRequestError(405, 'Use GET to read images.')
    const folder = grants.get(grant)
    if (!folder) throw new ImageRequestError(403, 'Confirm the assigned directory to view its images.')
    if (operation !== 'list' && operation !== 'thumbnail' && operation !== 'image') {
      throw new ImageRequestError(404, 'Unknown image request.')
    }
    const argument = operation === 'list' ? url.searchParams.get('offset') ?? '0' : url.searchParams.get('name') ?? ''
    if (argument.includes('\0') || (operation === 'list' ? !/^\d{1,8}$/.test(argument) : !argument || argument.length > 1024)) {
      throw new ImageRequestError(400, 'Invalid image request.')
    }
    if (activeReads >= 12) throw new ImageRequestError(503, 'Too many images are loading. Try again.')
    activeReads++
    try {
      const fingerprint = url.searchParams.get('fingerprint') ?? ''
      if (fingerprint && !/^[a-f0-9]{64}$/.test(fingerprint)) throw new ImageRequestError(400, 'Invalid image revision.')
      const projectId = url.searchParams.get('project')
      const directoryId = url.searchParams.get('directory')
      let reviews: ReturnType<ProjectRepository['imageReviews']> = []
      if (operation === 'list' && projectId && directoryId) {
        repository ??= new ProjectRepository(databasePath)
        reviews = repository.imageReviews({ projectId, directoryId, directoryPath: folder.path })
      }
      const anchor = url.searchParams.get('anchor') ?? undefined
      const delta = Number(url.searchParams.get('delta'))
      if (anchor && (anchor.length > 1024 || (delta !== -1 && delta !== 1))) {
        throw new ImageRequestError(400, 'Invalid image navigation request.')
      }
      const value = await read(operation, folder.root, argument, 'read', fingerprint, { reviews, anchor, delta })
      if (res.destroyed) return
      if (!grants.has(grant)) throw new ImageRequestError(403, 'The directory is no longer open.')
      if (operation === 'list') {
        const { moved, ...page } = value as { moved: [number, string][] }
        if (moved.length && projectId && directoryId) {
          repository?.reconnect({ projectId, directoryId, directoryPath: folder.path }, moved)
        }
        return sendJson(res, 200, page)
      }
      const { mime, bytes } = value as { mime: string; bytes: Buffer }
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Type', mime)
      res.end(bytes)
    } finally {
      activeReads--
    }
  }

  function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/project-images/')) return next()
    void handle(req, res, url).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ImageRequestError || error instanceof ProjectError) return sendJson(res, error.status, { error: error.message })
      sendJson(res, 500, { error: 'The local image service failed.' })
    })
  }

  const close = () => { repository?.close(); repository = undefined }

  return {
    name: 'scope-project-images',
    configureServer(server) { server.middlewares.use(middleware); server.httpServer?.once('close', close) },
    configurePreviewServer(server) { server.middlewares.use(middleware); server.httpServer?.once('close', close) },
  }
}

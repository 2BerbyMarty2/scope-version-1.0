import { randomUUID } from 'node:crypto'
import { realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ImageRequestError, projectImages } from '../ProjectImages.ts'
import { projectSummary } from '../ProjectSummary.ts'
import { findExports } from '../ExportFinder.ts'
import { batchPreprocess } from '../BatchPreprocess.ts'
import { datasetExport } from '../DatasetExport.ts'
import { imagePreview } from '../ImagePreview.ts'
import { modelInference } from '../ModelInference.ts'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { findExportsRequest } from '@scope/shared/datasetSchema'
import type { ImageSource } from '@scope/shared/annotationSchema'
import { isOwnPage, readJson, sendJson, type Routes } from './http.ts'

export function projectImageRoutes(projectRoot: string, databasePath: string, read = projectImages(projectRoot)): Routes {
  const preview = imagePreview(projectRoot)
  const dataset = datasetExport(projectRoot)
  const batch = batchPreprocess(projectRoot)
  let preprocessing = false
  const predict = modelInference(projectRoot)
  let predicting = false
  let exporting = false
  let activePreviews = 0
  // A restored grant came from a remembered folder. It is for reading only: saving needs the picker.
  type Grant = { root: string; path: string; project?: string; directory?: string; restored?: boolean }
  const grants = new Map<string, Grant>()
  // Folders confirmed for saving. Kept apart, so they never give read access and only they can be written to.
  const destinations = new Map<string, Grant>()
  function addGrant(entry: Grant, list = grants) {
    if (list.size >= 128) list.delete(list.keys().next().value!)
    const grant = randomUUID()
    list.set(grant, entry)
    return grant
  }
  // Folders chosen with pick-directory, as real paths. One that is then assigned to a project for reading
  // is remembered when the project first opens it, once. A path the page only typed is never in here.
  const picked = new Set<string>()
  const assignedPath = (path: string) => realpathSync(path.replace(/^~(?=$|[/\\])/, homedir()))
  function unpick(path: string) {
    try { picked.delete(assignedPath(path)) } catch { /* gone */ }
  }
  let repository: ProjectRepository | undefined
  let choosing = false
  let activeReads = 0

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ImageRequestError(403, 'Open the app on this computer to access images.')
    const operation = url.pathname.slice('/api/project-images/'.length)
    if (operation === 'pick-directory' || operation === 'choose-destination') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to open the folder picker.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Open the folder picker from the app.')
      }
      const start = url.searchParams.get('start') ?? ''
      if (start.length > 4096 || start.includes('\0')) throw new ImageRequestError(400, 'Invalid starting folder.')
      if (choosing) throw new ImageRequestError(409, 'A folder picker is already open.')
      choosing = true
      try {
        const saving = operation === 'choose-destination'
        const path = await read(saving ? 'destination' : 'pick', start) as string | null
        if (res.destroyed) return
        if (path === null) return sendJson(res, 200, { cancelled: true })
        if (saving) return sendJson(res, 200, { path, grant: addGrant({ root: path, path }, destinations) })
        try {
          if (picked.size >= 64) picked.delete(picked.values().next().value!)
          picked.add(realpathSync(path))
        } catch { /* gone already: nothing to remember */ }
        return sendJson(res, 200, { path })
      } finally {
        choosing = false
      }
    }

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
        const project = url.searchParams.get('project') ?? undefined
        const directory = url.searchParams.get('directory') ?? undefined
        let remembered = false
        if (project && directory) {
          repository ??= new ProjectRepository(databasePath)
          try {
            repository.rememberFolder({ projectId: project, directoryId: directory, directoryPath: path }, root)
            remembered = true
            picked.delete(root)
          } catch (error) {
            if (!(error instanceof ProjectError)) throw error // not assigned for reading
          }
        }
        sendJson(res, 200, { grant: addGrant({ root, path, project, directory }), remembered })
      } finally {
        choosing = false
      }
      return
    }

    if (operation === 'remembered' || operation === 'restore') {
      const project = url.searchParams.get('project') ?? ''
      const directory = url.searchParams.get('directory') ?? ''
      repository ??= new ProjectRepository(databasePath)
      if (operation === 'remembered' && req.method === 'GET') {
        return sendJson(res, 200, { directories: repository.rememberedFolders(project) })
      }
      if (req.method !== (operation === 'restore' ? 'POST' : 'DELETE')) throw new ImageRequestError(405, 'Method not allowed.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Manage folder access from the app.')
      }
      const assigned = () => repository!.list().find((entry) => entry.id === project)?.directories.find((entry) => entry.id === directory)
      if (operation === 'remembered') {
        const folder = assigned()
        if (folder) unpick(folder.path)
        repository.forgetFolder(project, directory)
        for (const [id, entry] of grants) if (entry.project === project && entry.directory === directory) grants.delete(id)
        return sendJson(res, 200, {})
      }
      let saved = repository.rememberedFolder(project, directory)
      const folder = saved ? undefined : assigned()
      if (folder && folder.access !== 'write') {
        try {
          const root = assignedPath(folder.path)
          if (picked.has(root)) {
            repository.rememberFolder({ projectId: project, directoryId: directory, directoryPath: folder.path }, root)
            picked.delete(root)
            saved = { path: folder.path, root }
          }
        } catch (error) {
          if (error instanceof ProjectError) throw error // otherwise the folder is gone
        }
      }
      if (!saved) return sendJson(res, 200, {})
      // A folder that was moved, or became a link to somewhere else, needs the picker again.
      let same = false
      try {
        // The assigned path must still lead there too: it may be a link that was pointed elsewhere.
        same = realpathSync(saved.root) === saved.root && assignedPath(saved.path) === saved.root && statSync(saved.root).isDirectory()
      } catch { /* gone */ }
      if (!same) return sendJson(res, 200, {})
      return sendJson(res, 200, { grant: addGrant({ ...saved, project, directory, restored: true }) })
    }

    if (operation === 'summary') {
      if (req.method !== 'GET') throw new ImageRequestError(405, 'Use GET to read the summary.')
      repository ??= new ProjectRepository(databasePath)
      const value = await projectSummary(repository, url.searchParams.get('project') ?? '',
        (root, reviews) => read('list', root, '0', 'read', '', { reviews }))
      return sendJson(res, 200, value)
    }

    const grant = url.searchParams.get('grant') ?? ''
    if (operation === 'grant' && req.method === 'DELETE') {
      grants.delete(grant)
      destinations.delete(grant)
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

    if (operation === 'find-exports') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to look for exports.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Look for exports from the app.')
      }
      const parsed = findExportsRequest.safeParse(await readJson(req))
      const folder = parsed.success ? grants.get(parsed.data.grant) : undefined
      if (!parsed.success || !folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      const found = await findExports(folder.root, parsed.data.project)
      repository ??= new ProjectRepository(databasePath)
      const added = repository.addFoundExports(parsed.data.project, parsed.data.directory, folder.path, found)
      return sendJson(res, 200, { added, skipped: found.skipped })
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
      const start = dataset.prepare(db, input, (id) => grants.get(id), (id) => destinations.get(id))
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

    if (operation === 'preprocess-folder') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to preprocess a folder.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Preprocess folders from the app.')
      }
      const input = await readJson(req)
      repository ??= new ProjectRepository(databasePath)
      const db = repository
      if (preprocessing) throw new ImageRequestError(409, 'A folder is already being preprocessed. Wait for it to finish.')
      const start = batch.prepare(input, (id) => grants.get(id), (id) => destinations.get(id), (project) => {
        // Also refuses a source folder that is no longer assigned for reading.
        const source = grants.get(input.source.grant)!
        return db.dataset(project, [{ directoryId: String(input.source.directory), directoryPath: source.path }]).project.name
      })
      preprocessing = true
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      res.setHeader('Content-Type', 'application/x-ndjson')
      res.setHeader('Cache-Control', 'no-store')
      const send = (line: object) => { if (!res.destroyed) res.write(JSON.stringify(line) + '\n') }
      try {
        send({ result: await start((progress) => send({ progress }), dropped.signal) })
      } catch (error) {
        send({ error: error instanceof ImageRequestError ? error.message : 'Preprocessing failed.' })
      } finally {
        preprocessing = false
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
      if (anchor && (anchor.length > 1024 || ![-1, 0, 1].includes(delta))) {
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

  // Requests still being answered, so closing can wait for them to stop their programs.
  const working = new Set<Promise<void>>()

  function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (!url.pathname.startsWith('/api/project-images/')) return next()
    const task = handle(req, res, url).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ImageRequestError || error instanceof ProjectError) return sendJson(res, error.status, { error: error.message })
      sendJson(res, 500, { error: 'The local image service failed.' })
    })
    working.add(task)
    void task.finally(() => working.delete(task))
  }

  // The server drops its connections first, which aborts exports and previews. An open folder
  // picker can stay for minutes, so the wait has a limit.
  async function close() {
    await Promise.race([Promise.all(working), new Promise((done) => setTimeout(done, 3000).unref())])
    repository?.close()
    repository = undefined
  }

  return { handler: middleware, close }
}

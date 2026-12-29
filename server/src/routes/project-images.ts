import { randomUUID } from 'node:crypto'
import { createReadStream, realpathSync, statSync } from 'node:fs'
import { basename, dirname } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ImageRequestError, projectImages } from '../ProjectImages.ts'
import { projectSummary } from '../ProjectSummary.ts'
import { findExports } from '../ExportFinder.ts'
import { batchPreprocess } from '../BatchPreprocess.ts'
import { datasetExport } from '../DatasetExport.ts'
import { deliveryExport } from '../DeliveryExport.ts'
import { exportJobs } from '../ExportJobs.ts'
import { exportProposals } from '../ExportProposals.ts'
import { assignedPath, stillLeadsThere } from '../folderGrants.ts'
import { imagePreview } from '../ImagePreview.ts'
import { modelInference } from '../ModelInference.ts'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { findExportsRequest } from '@scope/shared/datasetSchema'
import type { ImageSource } from '@scope/shared/annotationSchema'
import { isOwnPage, readJson, sendJson, type Routes } from './http.ts'

// /api/project-images/* reads and writes the folders the user confirmed. /api/exports/* runs dataset
// exports and folder preprocessing as jobs, and is here because it needs the same folder grants.
export function projectImageRoutes(
  projectRoot: string, databasePath: string, read = projectImages(projectRoot),
  // Shared with the agent routes, which add to it. The app's page lists and dismisses.
  proposals = exportProposals(),
): Routes & { busy(projectId: string): boolean } {
  const preview = imagePreview(projectRoot)
  const dataset = datasetExport(projectRoot)
  const delivery = deliveryExport(projectRoot)
  const batch = batchPreprocess(projectRoot)
  const jobs = exportJobs()
  const predict = modelInference(projectRoot)
  let predicting = false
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
  function unpick(path: string) {
    try { picked.delete(assignedPath(path)) } catch { /* gone */ }
  }
  let repository: ProjectRepository | undefined
  let choosing = false
  let activeReads = 0

  // POST /api/exports/jobs              starts a dataset export
  // POST /api/exports/folder-runs       starts preprocessing a whole folder
  // POST /api/exports/deliveries        starts a named image/label folder or ZIP delivery
  // GET  /api/exports/deliveries/:zipId/download   streams a finished ZIP delivery
  // GET  /api/exports/jobs?project=     the project's jobs, newest first
  // GET  /api/exports/jobs/:id          one job, with its progress
  // POST /api/exports/jobs/:id/cancel   stops it
  // GET  /api/exports/proposals?project=            what an agent app suggested for the project
  // DELETE /api/exports/proposals/:id?project=      dismisses it
  async function handleJobs(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ImageRequestError(403, 'Open the app on this computer to export.')
    const path = url.pathname.slice('/api/exports/'.length)
    const project = url.searchParams.get('project') ?? ''
    if (req.method === 'GET') {
      const zipDownload = /^deliveries\/([^/]+)\/download$/.exec(path)?.[1]
      if (zipDownload) {
        const entry = delivery.getZip(decodeURIComponent(zipDownload))
        if (!entry) throw new ImageRequestError(404, 'This ZIP download is no longer available. Run the export again.')
        let size: number
        try { size = statSync(entry.filePath).size } catch {
          throw new ImageRequestError(404, 'This ZIP file is no longer available.')
        }
        const safeName = entry.downloadName.replace(/["\\\r\n]/g, '_')
        res.statusCode = 200
        res.setHeader('Content-Type', 'application/zip')
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`)
        res.setHeader('Content-Length', String(size))
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('X-Content-Type-Options', 'nosniff')
        await new Promise<void>((resolve, reject) => {
          const stream = createReadStream(entry.filePath)
          stream.on('error', reject)
          res.on('close', () => { stream.destroy(); resolve() })
          res.on('finish', resolve)
          stream.pipe(res)
        })
        return
      }
    }
    if (req.method === 'GET' && path === 'proposals') return sendJson(res, 200, proposals.list(project))
    const dismissed = /^proposals\/([^/]+)$/.exec(path)?.[1]
    if (dismissed) {
      if (req.method !== 'DELETE') throw new ImageRequestError(405, 'Method not allowed.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Dismiss proposals from the app.')
      }
      proposals.remove(dismissed, project)
      return sendJson(res, 200, {})
    }
    if (req.method === 'GET') {
      if (path === 'jobs') return sendJson(res, 200, jobs.list(url.searchParams.get('project') ?? ''))
      const id = /^jobs\/([^/]+)$/.exec(path)?.[1]
      if (id) return sendJson(res, 200, jobs.get(id))
    }
    const cancelled = /^jobs\/([^/]+)\/cancel$/.exec(path)?.[1]
    if (path !== 'jobs' && path !== 'folder-runs' && path !== 'deliveries' && !cancelled) throw new ImageRequestError(404, 'Unknown export request.')
    if (req.method !== 'POST') throw new ImageRequestError(405, 'Method not allowed.')
    if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
      throw new ImageRequestError(403, 'Export from the app.')
    }
    if (cancelled) return sendJson(res, 200, jobs.cancel(cancelled))

    const input = await readJson(req)
    repository ??= new ProjectRepository(databasePath, { create: false })
    const db = repository
    // Nothing is awaited from here to the start, so the folders and the project are still as checked.
    jobs.assertFree()
    if (path === 'jobs') {
      const run = dataset.prepare(db, input, (id) => grants.get(id), (id) => destinations.get(id))
      const job = jobs.start(input.project, 'dataset', run)
      // The export a proposal asked for has started, so the proposal is done with.
      if (typeof input.proposal === 'string') proposals.remove(input.proposal, job.projectId)
      return sendJson(res, 202, job)
    }
    if (path === 'deliveries') {
      const run = delivery.prepare(db, input, (id) => grants.get(id), (id) => destinations.get(id))
      return sendJson(res, 202, jobs.start(input.project, 'delivery', run))
    }
    const run = batch.prepare(input, (id) => grants.get(id), (id) => destinations.get(id), (project) => {
      // Also refuses a source folder that is no longer assigned for reading.
      const source = grants.get(input.source.grant)!
      return db.dataset(project, [{ directoryId: String(input.source.directory), directoryPath: source.path }]).project.name
    })
    return sendJson(res, 202, jobs.start(input.project, 'preprocess', run))
  }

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
          repository ??= new ProjectRepository(databasePath, { create: false })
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
      repository ??= new ProjectRepository(databasePath, { create: false })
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
      if (!stillLeadsThere(saved)) return sendJson(res, 200, {})
      return sendJson(res, 200, { grant: addGrant({ ...saved, project, directory, restored: true }) })
    }

    if (operation === 'summary') {
      if (req.method !== 'GET') throw new ImageRequestError(405, 'Use GET to read the summary.')
      repository ??= new ProjectRepository(databasePath, { create: false })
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
        repository ??= new ProjectRepository(databasePath, { create: false })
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
      repository ??= new ProjectRepository(databasePath, { create: false })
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
      repository ??= new ProjectRepository(databasePath, { create: false })
      const added = repository.addFoundExports(parsed.data.project, parsed.data.directory, folder.path, found)
      return sendJson(res, 200, { added, skipped: found.skipped })
    }

    if (operation === 'delivery-preview') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to preview output.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Preview output from the app.')
      }
      const input = await readJson(req)
      repository ??= new ProjectRepository(databasePath, { create: false })
      const db = repository
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      for (const source of Array.isArray(input?.sources) ? input.sources.slice(0, 50) : []) {
        const folder = grants.get(source?.grant)
        if (!folder) continue
        const identity = { projectId: String(input.project), directoryId: String(source.directory), directoryPath: folder.path }
        const { moved } = await read('list', folder.root, '0', 'read', '', { reviews: db.imageReviews(identity) }) as { moved: [number, string][] }
        db.reconnect(identity, moved)
      }
      const value = await delivery.preview(db, input, (id) => grants.get(id), dropped.signal)
      if (!res.destroyed) sendJson(res, 200, value)
      return
    }

    if (operation === 'dataset-check') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to check a dataset.')
      if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
        throw new ImageRequestError(403, 'Export datasets from the app.')
      }
      const input = await readJson(req)
      repository ??= new ProjectRepository(databasePath, { create: false })
      const db = repository
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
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
        repository ??= new ProjectRepository(databasePath, { create: false })
        reviews = repository.imageReviews({ projectId, directoryId, directoryPath: folder.path })
      }
      const anchor = url.searchParams.get('anchor') ?? undefined
      const delta = Number(url.searchParams.get('delta'))
      if (anchor && (anchor.length > 1024 || ![-1, 0, 1].includes(delta))) {
        throw new ImageRequestError(400, 'Invalid image navigation request.')
      }
      const filter = url.searchParams.get('filter') ?? undefined
      const value = await read(operation, folder.root, argument, 'read', fingerprint, { reviews, anchor, delta, filter })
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
    const answer = url.pathname.startsWith('/api/project-images/') ? handle
      : url.pathname.startsWith('/api/exports/') ? handleJobs : undefined
    if (!answer) return next()
    const task = answer(req, res, url).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ImageRequestError || error instanceof ProjectError) return sendJson(res, error.status, { error: error.message })
      sendJson(res, 500, { error: 'The local image service failed.' })
    })
    working.add(task)
    void task.finally(() => working.delete(task))
  }

  // The server drops its connections first, which aborts previews; jobs are stopped here, so no program
  // is left writing. An open folder picker can stay for minutes, so the wait has a limit.
  async function close() {
    const stopped = jobs.close()
    await Promise.race([Promise.all([...working, stopped]), new Promise((done) => setTimeout(done, 5000).unref())])
    delivery.cleanup()
    repository?.close()
    repository = undefined
  }

  return { handler: middleware, close, busy: jobs.busy }
}

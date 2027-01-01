import { realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { ImageSource } from '@scope/shared/annotationSchema'
import { findExportsRequest } from '@scope/shared/datasetSchema'
import { managedDirectoryId, managedDirectoryPath, parseManagedDatasetId } from '@scope/shared/managedDataSchema'
import { datasetExport } from '../DatasetExport.ts'
import { deliveryExport } from '../DeliveryExport.ts'
import { findExports } from '../ExportFinder.ts'
import { exportProposals } from '../ExportProposals.ts'
import { assignedPath, stillLeadsThere } from '../folderGrants.ts'
import { FolderGrantStore } from '../http/grantStore.ts'
import { hasSameOrigin, isOwnPage, readJson, sendJson, type Routes } from '../http/guards.ts'
import { imagePreview } from '../ImagePreview.ts'
import { modelInference } from '../ModelInference.ts'
import { ImageRequestError, projectImages } from '../ProjectImages.ts'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { projectSummary } from '../ProjectSummary.ts'
import { createExportRoutes } from './exports.ts'

// /api/project-images/* reads and writes the folders the user confirmed.
// /api/exports/* is handled by ./exports.ts and shares the same FolderGrantStore.
export function projectImageRoutes(
  projectRoot: string, databasePath: string, read = projectImages(projectRoot),
  // Shared with the agent routes, which add to it. The app's page lists and dismisses.
  proposals = exportProposals(),
  workspaceRoot = dirname(databasePath),
): Routes & { busy(projectId: string): boolean } {
  const preview = imagePreview(projectRoot)
  const dataset = datasetExport(projectRoot)
  const delivery = deliveryExport(projectRoot)
  const predict = modelInference(projectRoot)
  const grants = new FolderGrantStore()
  let predicting = false
  let activePreviews = 0
  let repository: ProjectRepository | undefined
  let choosing = false
  let activeReads = 0

  const getDb = () => (repository ??= new ProjectRepository(databasePath, { create: false }))
  const exportsRoute = createExportRoutes({
    projectRoot,
    workspaceRoot,
    grants,
    proposals,
    getDb,
    dataset,
    delivery,
  })

  async function reconnectSources(db: ProjectRepository, input: { project?: unknown; sources?: unknown }) {
    for (const source of Array.isArray(input?.sources) ? input.sources.slice(0, 50) : []) {
      const folder = grants.getRead(source?.grant)
      if (!folder || folder.recursive) continue
      const identity = { projectId: String(input.project), directoryId: String(source.directory), directoryPath: folder.path }
      const { moved } = await read('list', folder.root, '0', 'read', '', { reviews: db.imageReviews(identity) }) as { moved: [number, string][] }
      db.reconnect(identity, moved)
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ImageRequestError(403, 'Open the app on this computer to access images.')
    const operation = url.pathname.slice('/api/project-images/'.length)
    if (operation === 'pick-directory' || operation === 'choose-destination') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to open the folder picker.')
      if (!hasSameOrigin(req)) throw new ImageRequestError(403, 'Open the folder picker from the app.')
      const start = url.searchParams.get('start') ?? ''
      if (start.length > 4096 || start.includes('\0')) throw new ImageRequestError(400, 'Invalid starting folder.')
      if (choosing) throw new ImageRequestError(409, 'A folder picker is already open.')
      choosing = true
      try {
        const saving = operation === 'choose-destination'
        const pickedPath = await read(saving ? 'destination' : 'pick', start) as string | null
        if (res.destroyed) return
        if (pickedPath === null) return sendJson(res, 200, { cancelled: true })
        if (saving) return sendJson(res, 200, { path: pickedPath, grant: grants.addDestination({ root: pickedPath, path: pickedPath }) })
        grants.recordPicked(pickedPath)
        return sendJson(res, 200, { path: pickedPath })
      } finally {
        choosing = false
      }
    }

    if (operation === 'choose') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to open the folder picker.')
      if (!hasSameOrigin(req)) throw new ImageRequestError(403, 'Open the folder picker from the app.')
      const folderPath = url.searchParams.get('path')
      if (!folderPath || folderPath.length > 4096 || folderPath.includes('\0')) throw new ImageRequestError(400, 'Assign a valid directory first.')
      if (choosing) throw new ImageRequestError(409, 'A folder picker is already open.')
      choosing = true
      try {
        const root = await read('choose', folderPath) as string
        if (res.destroyed) return
        const project = url.searchParams.get('project') ?? undefined
        const directory = url.searchParams.get('directory') ?? undefined
        let remembered = false
        if (project && directory) {
          try {
            getDb().rememberFolder({ projectId: project, directoryId: directory, directoryPath: folderPath }, root)
            remembered = true
            grants.deletePickedRoot(root)
          } catch (error) {
            if (!(error instanceof ProjectError)) throw error // not assigned for reading
          }
        }
        sendJson(res, 200, { grant: grants.addRead({ root, path: folderPath, project, directory }), remembered })
      } finally {
        choosing = false
      }
      return
    }

    if (operation === 'remembered' || operation === 'restore') {
      const project = url.searchParams.get('project') ?? ''
      const directory = url.searchParams.get('directory') ?? ''
      const db = getDb()
      if (operation === 'remembered' && req.method === 'GET') {
        const managed = db.datasets(project).map((ds) => managedDirectoryId(ds.id))
        return sendJson(res, 200, { directories: [...managed, ...db.rememberedFolders(project)] })
      }
      if (req.method !== (operation === 'restore' ? 'POST' : 'DELETE')) throw new ImageRequestError(405, 'Method not allowed.')
      if (!hasSameOrigin(req)) throw new ImageRequestError(403, 'Manage folder access from the app.')
      const managedId = parseManagedDatasetId(directory)
      if (operation === 'restore' && managedId) {
        db.datasetRecord(project, managedId)
        let filesRoot: string
        try {
          filesRoot = realpathSync(join(workspaceRoot, 'projects', project, 'datasets', managedId, 'files'))
        } catch {
          throw new ImageRequestError(404, 'This dataset’s files are missing from the workspace.')
        }
        return sendJson(res, 200, {
          grant: grants.addRead({
            root: filesRoot,
            path: managedDirectoryPath(managedId),
            project,
            directory,
            restored: true,
            recursive: true,
          }),
        })
      }
      const assigned = () => db.list().find((entry) => entry.id === project)?.directories.find((entry) => entry.id === directory)
      if (operation === 'remembered') {
        const folder = assigned()
        if (folder) grants.unpickAssigned(folder.path)
        db.forgetFolder(project, directory)
        grants.revokeForDirectory(project, directory)
        return sendJson(res, 200, {})
      }
      let saved = db.rememberedFolder(project, directory)
      const folder = saved ? undefined : assigned()
      if (folder && folder.access !== 'write') {
        try {
          const root = assignedPath(folder.path)
          if (grants.hasPicked(root)) {
            db.rememberFolder({ projectId: project, directoryId: directory, directoryPath: folder.path }, root)
            grants.deletePickedRoot(root)
            saved = { path: folder.path, root }
          }
        } catch (error) {
          if (error instanceof ProjectError) throw error // otherwise the folder is gone
        }
      }
      if (!saved || !stillLeadsThere(saved)) return sendJson(res, 200, {})
      return sendJson(res, 200, { grant: grants.addRead({ ...saved, project, directory, restored: true }) })
    }

    if (operation === 'summary') {
      if (req.method !== 'GET') throw new ImageRequestError(405, 'Use GET to read the summary.')
      const value = await projectSummary(getDb(), url.searchParams.get('project') ?? '',
        (root, reviews) => read('list', root, '0', 'read', '', { reviews }))
      return sendJson(res, 200, value)
    }

    const grant = url.searchParams.get('grant') ?? ''
    if (operation === 'grant' && req.method === 'DELETE') {
      grants.revoke(grant)
      return sendJson(res, 200, {})
    }

    if (operation === 'annotations') {
      if (req.method !== 'GET' && req.method !== 'PUT') throw new ImageRequestError(405, 'Use GET or PUT for annotations.')
      if (req.method === 'PUT' && !hasSameOrigin(req)) throw new ImageRequestError(403, 'Save annotations from the app.')
      const folder = grants.getRead(grant)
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
        if (res.destroyed || !grants.hasRead(grant)) throw new ImageRequestError(403, 'The directory is no longer open.')
        const db = getDb()
        const value = req.method === 'PUT'
          ? db.saveAnnotations(identity, source, input)
          : db.annotations(identity, source)
        return sendJson(res, 200, value)
      } finally {
        activeReads--
      }
    }

    if (operation === 'reveal-export') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to show an export.')
      if (!hasSameOrigin(req)) throw new ImageRequestError(403, 'Show exports from the app.')
      // The path comes from the export's own record, never from the page.
      const saved = getDb().exports(url.searchParams.get('project') ?? '').find((entry) => entry.id === url.searchParams.get('export'))
      if (!saved?.present) throw new ImageRequestError(404, 'This export is no longer where it was saved.')
      await read('reveal', dirname(saved.path), basename(saved.path))
      return sendJson(res, 200, {})
    }

    if (operation === 'find-exports') {
      if (req.method !== 'POST') throw new ImageRequestError(405, 'Use POST to look for exports.')
      if (!hasSameOrigin(req)) throw new ImageRequestError(403, 'Look for exports from the app.')
      const parsed = findExportsRequest.safeParse(await readJson(req))
      const folder = parsed.success ? grants.getRead(parsed.data.grant) : undefined
      if (!parsed.success || !folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      const found = await findExports(folder.root, parsed.data.project)
      const added = getDb().addFoundExports(parsed.data.project, parsed.data.directory, folder.path, found)
      return sendJson(res, 200, { added, skipped: found.skipped })
    }

    if (operation === 'delivery-preview' || operation === 'dataset-check') {
      const isDelivery = operation === 'delivery-preview'
      if (req.method !== 'POST') throw new ImageRequestError(405, isDelivery ? 'Use POST to preview output.' : 'Use POST to check a dataset.')
      if (!hasSameOrigin(req)) throw new ImageRequestError(403, isDelivery ? 'Preview output from the app.' : 'Export datasets from the app.')
      const input = await readJson(req)
      const db = getDb()
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      await reconnectSources(db, input)
      const value = isDelivery
        ? await delivery.preview(db, input, (id) => grants.getRead(id), dropped.signal)
        : await dataset.check(db, input, (id) => grants.getRead(id), dropped.signal)
      if (!res.destroyed) sendJson(res, 200, value)
      return
    }

    if (operation === 'preview' || operation === 'predict') {
      const isPreview = operation === 'preview'
      if (req.method !== 'POST') {
        throw new ImageRequestError(405, isPreview ? 'Use POST to preview preprocessing steps.' : 'Use POST to run a model.')
      }
      if (!hasSameOrigin(req)) {
        throw new ImageRequestError(403, isPreview ? 'Preview preprocessing steps from the app.' : 'Run models from the app.')
      }
      const folder = grants.getRead(grant)
      if (!folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      const name = url.searchParams.get('name') ?? ''
      const fingerprint = url.searchParams.get('fingerprint') ?? ''
      if (!name || name.includes('\0') || name.length > 1024 || !/^[a-f0-9]{64}$/.test(fingerprint)) {
        throw new ImageRequestError(400, 'Invalid image request.')
      }
      const input = await readJson(req)
      if (isPreview && activePreviews >= 4) throw new ImageRequestError(503, 'Too many previews are running. Try again.')
      if (!isPreview && predicting) throw new ImageRequestError(503, 'A model is already running. Try again in a moment.')
      if (isPreview) activePreviews++
      else predicting = true
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      try {
        const value = isPreview
          ? await preview(folder.root, name, fingerprint, input, dropped.signal)
          : await predict(folder.root, name, fingerprint, input, dropped.signal)
        if (res.destroyed) return
        if (!grants.hasRead(grant)) throw new ImageRequestError(403, 'The directory is no longer open.')
        return sendJson(res, 200, value)
      } finally {
        if (isPreview) activePreviews--
        else predicting = false
      }
    }

    if (req.method !== 'GET') throw new ImageRequestError(405, 'Use GET to read images.')
    const folder = grants.getRead(grant)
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
        reviews = getDb().imageReviews({ projectId, directoryId, directoryPath: folder.path })
      }
      const anchor = url.searchParams.get('anchor') ?? undefined
      const delta = Number(url.searchParams.get('delta'))
      if (anchor && (anchor.length > 1024 || ![-1, 0, 1].includes(delta))) {
        throw new ImageRequestError(400, 'Invalid image navigation request.')
      }
      const filter = url.searchParams.get('filter') ?? undefined
      const rawQuery = url.searchParams.get('query') ?? undefined
      if (rawQuery !== undefined && (rawQuery.length > 256 || rawQuery.includes('\0'))) {
        throw new ImageRequestError(400, 'Invalid image filter query.')
      }
      const query = rawQuery?.trim() || undefined
      const value = await read(operation, folder.root, argument, 'read', fingerprint, {
        reviews, anchor, delta, filter, query, recursive: folder.recursive,
      })
      if (res.destroyed) return
      if (!grants.hasRead(grant)) throw new ImageRequestError(403, 'The directory is no longer open.')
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
      : url.pathname.startsWith('/api/exports/') ? exportsRoute.handle : undefined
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
    const stopped = exportsRoute.stopJobs()
    await Promise.race([Promise.all([...working, stopped]), new Promise((done) => setTimeout(done, 5000).unref())])
    exportsRoute.cleanup()
    repository?.close()
    repository = undefined
  }

  return { handler: middleware, close, busy: exportsRoute.busy }
}

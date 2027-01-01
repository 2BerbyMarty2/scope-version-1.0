import type { IncomingMessage, ServerResponse } from 'node:http'
import { bundleImportRequest, MAX_BUNDLE_BYTES } from '@scope/shared/projectBundleSchema'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { hasSameOrigin, isOwnPage, readJson, sendJson, type Routes } from './http.ts'

const tooLarge = () => new ProjectError(413, 'Project files are limited to 50 MB.')

// Project files are far bigger than the other requests readJson takes.
async function readBundleRequest(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new ProjectError(415, 'Send project data as JSON.')
  }
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    // The file, and a little for what surrounds it.
    if (bytes > MAX_BUNDLE_BYTES + 1024) throw tooLarge()
    chunks.push(chunk)
  }
  let body: unknown
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ProjectError(400, 'The project file is invalid JSON.')
  }
  const parsed = bundleImportRequest.safeParse(body)
  if (!parsed.success) throw new ProjectError(400, 'Choose what to do with the project file.')
  return parsed.data
}

export function projectRoutes(
  databasePath: string,
  // Why a project can't be deleted right now, if it can't.
  busy?: (projectId: string) => string | undefined,
  discardRuns?: (runIds: string[]) => Promise<void>,
  discardProjectData?: (projectId: string) => void,
): Routes {
  let repository: ProjectRepository | undefined

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    if (!isOwnPage(req)) throw new ProjectError(403, 'Open the app on this computer to access projects.')
    if (req.method !== 'GET' && !hasSameOrigin(req)) {
      throw new ProjectError(403, 'Make project changes from the app.')
    }
    repository ??= new ProjectRepository(databasePath, { create: false })
    const db = repository
    if (path === '/api/projects') {
      if (req.method === 'GET') return sendJson(res, 200, db.list())
      if (req.method === 'POST') return sendJson(res, 201, db.create(await readJson(req)))
    } else if (path === '/api/projects/import' && req.method === 'POST') {
      return sendJson(res, 200, db.importProjects(await readJson(req)))
    } else if (path === '/api/projects/import-bundle' && req.method === 'POST') {
      const { action, bundle } = await readBundleRequest(req)
      return sendJson(res, 200, db.importBundle(bundle, action))
    } else if (/^\/api\/projects\/[^/]+\/bundle$/.test(path) && req.method === 'GET') {
      const bundle = db.exportBundle(decodeURIComponent(path.split('/')[3]!))
      // A file that couldn't be imported again is not handed out.
      if (Buffer.byteLength(JSON.stringify(bundle)) > MAX_BUNDLE_BYTES) throw tooLarge()
      return sendJson(res, 200, bundle)
    } else if (/^\/api\/projects\/[^/]+\/recipes\/[^/]+\/revisions$/.test(path) && req.method === 'GET') {
      const [projectId, , recipeId] = path.slice('/api/projects/'.length).split('/').map(decodeURIComponent)
      return sendJson(res, 200, db.recipeRevisions(projectId, recipeId))
    } else if (/^\/api\/projects\/[^/]+\/recipes(\/[^/]+)?$/.test(path)) {
      const [projectId, , recipeId] = path.slice('/api/projects/'.length).split('/').map(decodeURIComponent)
      if (recipeId === undefined) {
        if (req.method === 'GET') return sendJson(res, 200, db.recipes(projectId))
        if (req.method === 'POST') return sendJson(res, 201, db.createRecipe(projectId, await readJson(req)))
      } else {
        if (req.method === 'PATCH') return sendJson(res, 200, db.updateRecipe(projectId, recipeId, await readJson(req)))
        if (req.method === 'DELETE') {
          db.removeRecipe(projectId, recipeId)
          return sendJson(res, 200, {})
        }
      }
    } else if (/^\/api\/projects\/[^/]+\/exports(\/[^/]+)?$/.test(path)) {
      const [projectId, , exportId] = path.slice('/api/projects/'.length).split('/').map(decodeURIComponent)
      if (exportId === undefined && req.method === 'GET') return sendJson(res, 200, db.exports(projectId))
      if (exportId !== undefined && req.method === 'DELETE') {
        db.removeExport(projectId, exportId)
        return sendJson(res, 200, {})
      }
    } else if (/^\/api\/projects\/[^/]+\/graph$/.test(path)) {
      const projectId = decodeURIComponent(path.split('/')[3]!)
      if (req.method === 'GET') return sendJson(res, 200, db.graph(projectId))
      if (req.method === 'PUT') return sendJson(res, 200, db.saveGraph(projectId, await readJson(req)))
    } else {
      const id = decodeURIComponent(path.slice('/api/projects/'.length))
      if (req.method === 'PATCH') return sendJson(res, 200, db.update(id, await readJson(req)))
      if (req.method === 'DELETE') {
        const reason = busy?.(id)
        if (reason) throw new ProjectError(409, reason)
        const runIds = db.runs(id).map((run) => run.id)
        db.remove(id)
        // Not waited for: the project is gone either way, and the Trash can be slow.
        void discardRuns?.(runIds)
        discardProjectData?.(id)
        return sendJson(res, 200, {})
      }
    }
    throw new ProjectError(405, 'This project operation is unavailable.')
  }

  function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    if (path !== '/api/projects' && !path.startsWith('/api/projects/')) return next()
    void handle(req, res, path).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ProjectError) return sendJson(res, error.status, { error: error.message })
      console.error('Project storage request failed', error)
      sendJson(res, 503, { error: 'Project storage is unavailable. Try again.' })
    })
  }

  function close() {
    repository?.close()
    repository = undefined
  }

  return { handler: middleware, close }
}

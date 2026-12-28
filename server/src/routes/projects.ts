import type { IncomingMessage, ServerResponse } from 'node:http'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { isOwnPage, readJson, sendJson, type Routes } from './http.ts'

export function projectRoutes(
  databasePath: string, busy?: (projectId: string) => boolean, discardRuns?: (runIds: string[]) => Promise<void>,
): Routes {
  let repository: ProjectRepository | undefined

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    if (!isOwnPage(req)) throw new ProjectError(403, 'Open the app on this computer to access projects.')
    if (req.method !== 'GET' && req.headers.origin !== `http://${req.headers.host}` &&
      req.headers.origin !== `https://${req.headers.host}`) {
      throw new ProjectError(403, 'Make project changes from the app.')
    }
    repository ??= new ProjectRepository(databasePath)
    const db = repository
    if (path === '/api/projects') {
      if (req.method === 'GET') return sendJson(res, 200, db.list())
      if (req.method === 'POST') return sendJson(res, 201, db.create(await readJson(req)))
    } else if (path === '/api/projects/import' && req.method === 'POST') {
      return sendJson(res, 200, db.importProjects(await readJson(req)))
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
        if (busy?.(id)) throw new ProjectError(409, 'This project is training a model. Cancel the run first.')
        const runIds = db.runs(id).map((run) => run.id)
        db.remove(id)
        // Not waited for: the project is gone either way, and the Trash can be slow.
        void discardRuns?.(runIds)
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

import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { ProjectError, ProjectRepository } from '../../server/src/ProjectRepository.ts'
import { isOwnPage, sendJson } from './system-info'

export async function readJson(req: IncomingMessage) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') {
    throw new ProjectError(415, 'Send project data as JSON.')
  }
  const chunks: Buffer[] = []
  let bytes = 0
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length
    if (bytes > 2_000_000) throw new ProjectError(413, 'The project data is too large.')
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ProjectError(400, 'The project data is invalid JSON.')
  }
}

export function projectRoutes(databasePath: string, busy?: (projectId: string) => boolean): Plugin {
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
        db.remove(id)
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

  return {
    name: 'scope-project-storage',
    configureServer(server) {
      server.middlewares.use(middleware)
      server.httpServer?.once('close', close)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
      server.httpServer.once('close', close)
    },
  }
}

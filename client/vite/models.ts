import { dirname, join, resolve } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
import { modelDownloads } from '../../server/src/ModelDownloads.ts'
import { modelFiles } from '../../server/src/ModelFiles.ts'
import { ImageRequestError } from '../../server/src/ProjectImages.ts'
import { ProjectError, ProjectRepository } from '../../server/src/ProjectRepository.ts'
import { readJson } from './projects'
import { isOwnPage, sendJson } from './system-info'

// Model files. Errors are {error: message} with a 4xx or 5xx status.
//
//   GET    /api/models/downloads        Download[] of this server session
//   POST   /api/models/downloads        {modelId} -> 202 Download (starts or queues it)
//   DELETE /api/models/downloads/<id>   cancels -> Download
//   POST   /api/models/import/choose    opens the file picker -> {file: ChosenFile | null}
//   POST   /api/models/import           {token, name, basedOn, trusted: true} -> 201 {id}
//   PATCH  /api/models/<id>             {name} -> {id, name}
//   GET    /api/models/<id>/usage       ModelUsage
//   DELETE /api/models/<id>             moves models/<id>/ to the Trash -> {}
export function modelRoutes(projectRoot: string, databasePath: string): Plugin {
  let repository: ProjectRepository | undefined
  const downloads = modelDownloads(projectRoot, { removing: (id) => files.isRemoving(id) })
  const files = modelFiles(resolve(projectRoot), join(dirname(databasePath), 'runs'),
    () => repository ??= new ProjectRepository(databasePath),
    { downloading: downloads.busy, forgetDownload: downloads.forget })

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    if (!isOwnPage(req)) throw new ImageRequestError(403, 'Open the app on this computer to manage models.')
    if (req.method !== 'GET' && req.headers.origin !== `http://${req.headers.host}` &&
      req.headers.origin !== `https://${req.headers.host}`) {
      throw new ImageRequestError(403, 'Make model changes from the app.')
    }
    const [first = '', second, extra] = path.slice('/api/models/'.length).split('/').map(decodeURIComponent)
    if (extra === undefined) {
      if (first === 'downloads') {
        if (second === undefined) {
          if (req.method === 'GET') return sendJson(res, 200, downloads.list())
          if (req.method === 'POST') return sendJson(res, 202, downloads.start(await readJson(req)))
        } else if (req.method === 'DELETE') {
          return sendJson(res, 200, downloads.cancel(second))
        }
      } else if (first === 'import') {
        if (req.method === 'POST' && second === 'choose') return sendJson(res, 200, await files.choose())
        if (req.method === 'POST' && second === undefined) return sendJson(res, 201, await files.importModel(await readJson(req)))
      } else if (second === 'usage') {
        if (req.method === 'GET') return sendJson(res, 200, files.usage(first))
      } else if (first && second === undefined) {
        if (req.method === 'PATCH') return sendJson(res, 200, files.rename(first, await readJson(req)))
        if (req.method === 'DELETE') {
          await files.remove(first)
          return sendJson(res, 200, {})
        }
      }
    }
    throw new ImageRequestError(405, 'This model operation is unavailable.')
  }

  function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname
    if (!path.startsWith('/api/models/')) return next()
    void handle(req, res, path).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ImageRequestError || error instanceof ProjectError) return sendJson(res, error.status, { error: error.message })
      if (error instanceof URIError) return sendJson(res, 400, { error: 'That is not a model id.' })
      console.error('Model request failed', error)
      sendJson(res, 500, { error: 'The local model service failed.' })
    })
  }

  function mount(server: ViteDevServer | PreviewServer) {
    downloads.cleanUp()
    server.middlewares.use(middleware)
    server.httpServer?.once('close', () => {
      downloads.stop()
      repository?.close()
      repository = undefined
    })
  }

  return { name: 'scope-models', configureServer: mount, configurePreviewServer: mount }
}

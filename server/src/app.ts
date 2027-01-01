import { existsSync, realpathSync, rmSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance } from 'fastify'
import type { WorkspaceStatus } from '@scope/shared/workspaceSchema'
import type { Config } from './config.ts'
import { datasetImports } from './DatasetImports.ts'
import { exportProposals } from './ExportProposals.ts'
import type { Runner } from './process.ts'
import { projectImages } from './ProjectImages.ts'
import { ProjectRepository } from './ProjectRepository.ts'
import { agentRoutes } from './routes/agent.ts'
import { backupRoutes } from './routes/backup.ts'
import { datasetRoutes } from './routes/datasets.ts'
import { isLocalHost, sendJson, type Routes } from './routes/http.ts'
import { modelFolderRoutes } from './routes/model-folders.ts'
import { modelRoutes } from './routes/models.ts'
import { projectImageRoutes } from './routes/project-images.ts'
import { projectRoutes } from './routes/projects.ts'
import { storageManagementRoutes } from './routes/storage.ts'
import { systemInfo } from './routes/system-info.ts'
import { trainingRoutes } from './routes/training.ts'
import { workspaceRoutes } from './routes/workspace.ts'
import { storageService } from './StorageService.ts'
import { workspaceHost, type WorkspaceHost } from './WorkspaceHost.ts'

// The server: the API under /api, and the built app (client/dist) when there is one.
//
// The API's handlers run on Node's own request and response before Fastify sees them, so it never
// parses, limits or times out their bodies, and they stream as they like. Fastify serves the files.

// The routes that need the workspace's database.
function storageRoutes(config: Config, getHost: () => WorkspaceHost): Routes[] {
  const training = trainingRoutes(config.root, config.database)
  const proposals = exportProposals()
  const datasets = datasetImports(config.root, config.workspaceRoot, config.database)
  const images = projectImageRoutes(config.root, config.database, projectImages(config.root), proposals, config.workspaceRoot)
  // Why a project can't be deleted right now, if it can't.
  const busy = (id: string) => training.busy(id) ? 'This project is training a model. Cancel the run first.'
    : datasets.busy(id) ? 'This project is importing a dataset. Cancel that first, or wait for it to finish.'
    : images.busy(id) ? 'This project is exporting or preprocessing images. Cancel that first, or wait for it to finish.' : undefined
  const anyBusy = () => {
    const repo = new ProjectRepository(config.database, { create: false })
    try {
      for (const project of repo.list()) {
        const reason = busy(project.id)
        if (reason) return reason
      }
      return undefined
    } finally {
      repo.close()
    }
  }
  const storage = storageService(getHost(), anyBusy)
  const discardProjectData = (projectId: string) => {
    rmSync(path.join(config.workspaceRoot, 'projects', projectId), { recursive: true, force: true })
  }
  return [
    images,
    storageManagementRoutes(getHost(), storage),
    datasetRoutes(datasets, busy),
    projectRoutes(config.database, busy, training.runs.discardFolders, discardProjectData),
    backupRoutes(config.root, config.database),
    modelRoutes(config.root, config.database),
    training,
    agentRoutes(config, training, proposals),
  ]
}

// Answered whether or not there is a workspace.
const needsNoStorage = (pathname: string) => pathname === '/api/model-folders' || pathname === '/api/system' ||
  pathname === '/api/system/plan' || pathname === '/api/diagnostics' || pathname.startsWith('/api/diagnostics/') ||
  pathname === '/api/workspace' || pathname.startsWith('/api/workspace/')

export async function buildApp(config: Config, run?: Runner): Promise<{ app: FastifyInstance; listener: RequestListener; host: WorkspaceHost }> {
  let host!: WorkspaceHost
  host = workspaceHost(config, (cfg) => storageRoutes(cfg, () => host))
  const always: Routes[] = [
    workspaceRoutes(host, run),
    modelFolderRoutes(config.modelsDir),
    systemInfo({ projectRoot: config.root, modelsDir: config.modelsDir }),
  ]

  let listener!: RequestListener
  const app = Fastify({
    serverFactory(fastify) {
      listener = (req, res) => {
        // Before anything, the files too: a name other than this computer's must get nothing.
        if (!isLocalHost(req)) return sendJson(res, 403, { error: 'Open the app on this computer.' })
        try {
          const { pathname } = new URL(req.url ?? '/', 'http://localhost')
          if (pathname !== '/api' && !pathname.startsWith('/api/')) return fastify(req, res)
          let routes = always
          if (!needsNoStorage(pathname)) {
            const storage = host.storage()
            // No path in the message: an agent app reads it too.
            if ('message' in storage) return sendJson(res, 503, { error: storage.message, code: 'workspace' })
            routes = storage.routes
          }
          const run = (index: number): void => {
            const route = routes[index]
            if (!route) {
              sendJson(res, 404, { error: 'There is nothing at this address.' })
              return
            }
            route.handler(req, res, () => run(index + 1))
          }
          run(0)
        } catch (error) {
          console.error('Request failed', error)
          if (res.headersSent) res.destroy()
          else sendJson(res, 400, { error: 'That request could not be read.' })
        }
      }
      return createServer(listener)
    },
  })

  if (existsSync(path.join(config.distDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.distDir,
      // Nothing but the built app: a copy of a database, or a link that leads out of it, is refused.
      allowedPath: (pathname, root) => {
        const file = path.join(String(root), pathname)
        if (/\.sqlite($|[-.])/i.test(file)) return false
        try {
          const real = realpathSync(file)
          const app = realpathSync(String(root))
          return real === app || real.startsWith(app + path.sep)
        } catch {
          return true // Not there: answered as missing.
        }
      },
    })
  }
  const built = () => app.hasReplyDecorator('sendFile')

  app.setNotFoundHandler((request, reply) => {
    const { pathname } = new URL(request.url, 'http://localhost')
    // A page of the app is answered by the app itself; a missing file is just missing.
    if (built() && (request.method === 'GET' || request.method === 'HEAD') && !pathname.startsWith('/assets/') &&
      request.headers.accept?.includes('text/html')) {
      return reply.sendFile('index.html')
    }
    reply.code(404)
    return built() ? { error: 'There is nothing at this address.' }
      : { error: 'The app is not built. Run "corepack pnpm build" in client/, or "corepack pnpm dev" there.' }
  })

  // Dropping the connections is what stops previews that are under way.
  app.addHook('preClose', async () => { app.server.closeAllConnections() })
  app.addHook('onClose', async () => { await Promise.all([host.close(), ...always.map((route) => route.close())]) })

  await app.ready()
  return { app, listener, host }
}

// Listens on this computer only: 127.0.0.1, and ::1 as well, since "localhost" can mean either.
export async function startServer(config: Config): Promise<{ port: number; close: () => Promise<void>; workspace: WorkspaceStatus }> {
  const { app, listener, host } = await buildApp(config)
  let second: Server | undefined
  const close = async () => {
    second?.close()
    second?.closeAllConnections()
    await app.close()
  }
  try {
    await app.listen({ host: '127.0.0.1', port: config.port })
    const { port } = app.server.address() as AddressInfo
    second = createServer(listener)
    await new Promise<void>((resolve, reject) => {
      second!.once('error', (error: NodeJS.ErrnoException) => {
        // A computer without IPv6 has no ::1 to listen on.
        if (error.code === 'EADDRINUSE') reject(error)
        else resolve()
      })
      second!.listen(port, '::1', () => resolve())
    })
    // Only now: a server that lost the port must not upgrade the database under the one running.
    return { port, close, workspace: host.status() }
  } catch (error) {
    await close()
    throw error
  }
}

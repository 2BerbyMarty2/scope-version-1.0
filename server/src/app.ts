import { existsSync } from 'node:fs'
import { createServer, type RequestListener, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import path from 'node:path'
import fastifyStatic from '@fastify/static'
import Fastify, { type FastifyInstance } from 'fastify'
import type { Config } from './config.ts'
import { exportProposals } from './ExportProposals.ts'
import { projectImages } from './ProjectImages.ts'
import { agentRoutes } from './routes/agent.ts'
import { backupRoutes } from './routes/backup.ts'
import { isLocalHost, sendJson, type Routes } from './routes/http.ts'
import { modelFolderRoutes } from './routes/model-folders.ts'
import { modelRoutes } from './routes/models.ts'
import { projectImageRoutes } from './routes/project-images.ts'
import { projectRoutes } from './routes/projects.ts'
import { systemInfo } from './routes/system-info.ts'
import { trainingRoutes } from './routes/training.ts'

// The server: the API under /api, and the built app (client/dist) when there is one.
//
// The API's handlers run on Node's own request and response before Fastify sees them, so it never
// parses, limits or times out their bodies, and they stream as they like. Fastify serves the files.
export async function buildApp(config: Config): Promise<{ app: FastifyInstance; listener: RequestListener }> {
  const training = trainingRoutes(config.root, config.database)
  const proposals = exportProposals()
  const images = projectImageRoutes(config.root, config.database, projectImages(config.root), proposals)
  // Why a project can't be deleted right now, if it can't.
  const busy = (id: string) => training.busy(id) ? 'This project is training a model. Cancel the run first.'
    : images.busy(id) ? 'This project is exporting or preprocessing images. Cancel that first, or wait for it to finish.' : undefined
  const routes: Routes[] = [
    modelFolderRoutes(config.modelsDir),
    systemInfo({ projectRoot: config.root, modelsDir: config.modelsDir }),
    images,
    projectRoutes(config.database, busy, training.runs.discardFolders),
    backupRoutes(config.root, config.database),
    modelRoutes(config.root, config.database),
    training,
    agentRoutes(config, training, proposals),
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
      // The database never belongs in the built app; refused even if a copy or a link ends up there.
      allowedPath: (pathname, root) => {
        const file = path.join(String(root), pathname)
        return !/\.sqlite($|[-.])/i.test(file) && !file.startsWith(config.database)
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
  app.addHook('onClose', async () => { await Promise.all(routes.map((route) => route.close())) })

  await app.ready()
  return { app, listener }
}

// Listens on this computer only: 127.0.0.1, and ::1 as well, since "localhost" can mean either.
export async function startServer(config: Config): Promise<{ port: number; close: () => Promise<void> }> {
  const { app, listener } = await buildApp(config)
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
    return { port, close }
  } catch (error) {
    await close()
    throw error
  }
}

import { dirname, join } from 'node:path'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { ImageRequestError } from '../ProjectImages.ts'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { trainingRuns } from '../TrainingRuns.ts'
import { isOwnPage, readJson, sendJson, type Routes } from './http.ts'

// Training runs. Each is a separate process that keeps going when this server stops; its folder
// sits beside the database, in `runs/`.
export function trainingRoutes(projectRoot: string, databasePath: string): Routes & {
  busy: (projectId: string) => boolean
  runs: ReturnType<typeof trainingRuns>
  runsDir: string
} {
  let repository: ProjectRepository | undefined
  const runsDir = join(dirname(databasePath), 'runs')
  const runs = trainingRuns(projectRoot, runsDir, () => repository ??= new ProjectRepository(databasePath, { create: false }))

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ImageRequestError(403, 'Open the app on this computer to train models.')
    if (req.method !== 'GET' && req.headers.origin !== `http://${req.headers.host}` &&
      req.headers.origin !== `https://${req.headers.host}`) {
      throw new ImageRequestError(403, 'Make training changes from the app.')
    }
    const project = url.searchParams.get('project') ?? ''
    const [id, action] = url.pathname.slice('/api/training/runs/'.length).split('/').map(decodeURIComponent)
    if (!id) {
      if (req.method === 'GET') return sendJson(res, 200, runs.list(project))
      if (req.method === 'POST') return sendJson(res, 201, await runs.start(project, await readJson(req), 'app'))
    } else if (action === undefined && req.method === 'GET') {
      return sendJson(res, 200, runs.get(project, id))
    } else if (action === undefined && req.method === 'DELETE') {
      await runs.remove(project, id)
      return sendJson(res, 200, {})
    } else if (action === 'resume' && req.method === 'POST') {
      return sendJson(res, 200, runs.resume(project, id))
    } else if (action === 'cancel' && req.method === 'POST') {
      return sendJson(res, 200, runs.cancel(project, id))
    } else if (action === 'publish' && req.method === 'POST') {
      return sendJson(res, 200, runs.publish(project, id, await readJson(req)))
    }
    throw new ImageRequestError(405, 'This training operation is unavailable.')
  }

  function middleware(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== '/api/training/runs' && !url.pathname.startsWith('/api/training/runs/')) return next()
    void handle(req, res, url).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ImageRequestError || error instanceof ProjectError) return sendJson(res, error.status, { error: error.message })
      console.error('Training request failed', error)
      sendJson(res, 500, { error: 'The local training service failed.' })
    })
  }

  const close = () => { repository?.close(); repository = undefined }

  return {
    handler: middleware,
    close,
    runs,
    runsDir,
    // Deleting a project while it trains would leave a run that nothing can show or cancel.
    busy: (projectId) => runs.list(projectId).some((run) => ['queued', 'running', 'cancelling'].includes(run.state)),
  }
}

import { createReadStream, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { batchPreprocess } from '../BatchPreprocess.ts'
import { datasetExport } from '../DatasetExport.ts'
import { deliveryExport } from '../DeliveryExport.ts'
import { exportJobs } from '../ExportJobs.ts'
import type { exportProposals } from '../ExportProposals.ts'
import type { FolderGrantStore } from '../http/grantStore.ts'
import { hasSameOrigin, isOwnPage, readJson, sendJson } from '../http/guards.ts'
import { ImageRequestError } from '../ProjectImages.ts'
import type { ProjectRepository } from '../ProjectRepository.ts'

export interface ExportRoutesOptions {
  projectRoot: string
  workspaceRoot: string
  grants: FolderGrantStore
  proposals: ReturnType<typeof exportProposals>
  getDb: () => ProjectRepository
  dataset?: ReturnType<typeof datasetExport>
  delivery?: ReturnType<typeof deliveryExport>
}

// Handles /api/exports/*: dataset exports, folder preprocessing runs, named deliveries,
// ZIP downloads, job polling/cancel, and agent export proposals.
export function createExportRoutes(options: ExportRoutesOptions) {
  const dataset = options.dataset ?? datasetExport(options.projectRoot)
  const delivery = options.delivery ?? deliveryExport(options.projectRoot)
  const batch = batchPreprocess(options.projectRoot)
  const jobs = exportJobs()
  const { grants, proposals, workspaceRoot, getDb } = options

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ImageRequestError(403, 'Open the app on this computer to export.')
    const routePath = url.pathname.slice('/api/exports/'.length)
    const project = url.searchParams.get('project') ?? ''

    if (req.method === 'GET') {
      const zipDownload = /^deliveries\/([^/]+)\/download$/.exec(routePath)?.[1]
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

    if (req.method === 'GET' && routePath === 'proposals') return sendJson(res, 200, proposals.list(project))
    const dismissed = /^proposals\/([^/]+)$/.exec(routePath)?.[1]
    if (dismissed) {
      if (req.method !== 'DELETE') throw new ImageRequestError(405, 'Method not allowed.')
      if (!hasSameOrigin(req)) throw new ImageRequestError(403, 'Dismiss proposals from the app.')
      proposals.remove(dismissed, project)
      return sendJson(res, 200, {})
    }

    if (req.method === 'GET') {
      if (routePath === 'jobs') return sendJson(res, 200, jobs.list(project))
      const id = /^jobs\/([^/]+)$/.exec(routePath)?.[1]
      if (id) return sendJson(res, 200, jobs.get(id))
    }

    const cancelled = /^jobs\/([^/]+)\/cancel$/.exec(routePath)?.[1]
    if (routePath !== 'jobs' && routePath !== 'folder-runs' && routePath !== 'deliveries' && !cancelled) {
      throw new ImageRequestError(404, 'Unknown export request.')
    }
    if (req.method !== 'POST') throw new ImageRequestError(405, 'Method not allowed.')
    if (!hasSameOrigin(req)) throw new ImageRequestError(403, 'Export from the app.')
    if (cancelled) return sendJson(res, 200, jobs.cancel(cancelled))

    const input = await readJson(req)
    const db = getDb()
    // Nothing is awaited from here to the start, so the folders and the project are still as checked.
    jobs.assertFree()
    if (routePath === 'jobs') {
      const run = dataset.prepare(db, input, (id) => grants.getRead(id), (id) => grants.getDestination(id), workspaceRoot)
      const job = jobs.start(input.project, 'dataset', run)
      // The export a proposal asked for has started, so the proposal is done with.
      if (typeof input.proposal === 'string') proposals.remove(input.proposal, job.projectId)
      return sendJson(res, 202, job)
    }
    if (routePath === 'deliveries') {
      const run = delivery.prepare(db, input, (id) => grants.getRead(id), (id) => grants.getDestination(id), workspaceRoot)
      return sendJson(res, 202, jobs.start(input.project, 'delivery', run))
    }
    const run = batch.prepare(input, (id) => grants.getRead(id), (id) => grants.getDestination(id), (projectId) => {
      // Also refuses a source folder that is no longer assigned for reading.
      const source = grants.getRead(input.source.grant)!
      return db.dataset(projectId, [{ directoryId: String(input.source.directory), directoryPath: source.path }]).project.name
    })
    return sendJson(res, 202, jobs.start(input.project, 'preprocess', run))
  }

  return {
    handle,
    busy: jobs.busy,
    stopJobs: () => jobs.close(),
    cleanup: () => delivery.cleanup(),
  }
}

import { createReadStream } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { kaggleSearchQuerySchema } from '@scope/shared/managedDataSchema'
import type { DatasetImportsService } from '../DatasetImports.ts'
import { ImageRequestError } from '../ProjectImages.ts'
import { ProjectError } from '../ProjectRepository.ts'
import { assertSameOrigin, isOwnPage, readJson, sendJson, type Routes } from './http.ts'

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
}

// Project-scoped managed dataset routes (Plan 17.2) and server-side Kaggle routes (Plan 17.4).
// All routes require localhost + same-origin for mutations and enforce project ownership.
export function datasetRoutes(
  service: DatasetImportsService,
  busyReason?: (projectId: string) => string | undefined,
): Routes {
  const checkOrigin = (req: IncomingMessage) => assertSameOrigin(req, 'Make dataset changes from the app.')

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ProjectError(403, 'Open the app on this computer to access datasets.')

    // Kaggle browsing routes (Plan 17.4 / 19.1)
    if (url.pathname === '/api/kaggle/status') {
      if (req.method !== 'GET') throw new ProjectError(405, 'Use GET for Kaggle status.')
      if (url.searchParams.get('verify') === '1') {
        const dropped = new AbortController()
        res.once('close', () => dropped.abort())
        return sendJson(res, 200, await service.kaggle.testConnection(dropped.signal))
      }
      return sendJson(res, 200, service.kaggle.connectionStatus())
    }
    if (url.pathname === '/api/kaggle/search') {
      if (req.method !== 'GET') throw new ProjectError(405, 'Use GET to search Kaggle.')
      const parsed = kaggleSearchQuerySchema.safeParse({
        search: url.searchParams.get('search') ?? '',
        page: url.searchParams.get('page') ?? '1',
        sortBy: url.searchParams.get('sortBy') ?? 'hottest',
        license: url.searchParams.get('license') ?? 'all',
        maxSizeMb: url.searchParams.get('maxSizeMb') ?? '0',
      })
      if (!parsed.success) throw new ProjectError(400, 'Invalid Kaggle search filters.')
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      return sendJson(res, 200, await service.kaggle.search(parsed.data, dropped.signal))
    }
    const kaggleDetail = /^\/api\/kaggle\/datasets\/([^/]+)\/([^/]+)$/.exec(url.pathname)
    if (kaggleDetail) {
      if (req.method !== 'GET') throw new ProjectError(405, 'Use GET to inspect a Kaggle dataset.')
      const owner = decodeURIComponent(kaggleDetail[1])
      const slug = decodeURIComponent(kaggleDetail[2])
      if (!/^[A-Za-z0-9._-]{1,100}$/.test(owner) || !/^[A-Za-z0-9._-]{1,120}$/.test(slug)) {
        throw new ProjectError(400, 'Invalid Kaggle dataset reference.')
      }
      const dropped = new AbortController()
      res.once('close', () => dropped.abort())
      return sendJson(res, 200, await service.kaggle.inspect(owner, slug, service.workspaceFreeBytes(), dropped.signal))
    }

    // Project-scoped managed dataset routes (Plan 17.2)
    const match = /^\/api\/projects\/([^/]+)\/datasets(\/.*)?$/.exec(url.pathname)
    if (!match) throw new ProjectError(404, 'Unknown dataset route.')
    const projectId = decodeURIComponent(match[1])
    const rest = match[2] ?? ''

    if (rest === '' || rest === '/') {
      if (req.method === 'GET') return sendJson(res, 200, service.listDatasets(projectId))
      throw new ProjectError(405, 'Use GET to list project datasets.')
    }
    if (rest === '/scan-local') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to scan a folder.')
      checkOrigin(req)
      return sendJson(res, 200, await service.scanLocalFolder())
    }
    if (rest === '/import-local') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to import a folder.')
      checkOrigin(req)
      return sendJson(res, 202, service.startLocal(projectId, await readJson(req)))
    }
    if (rest === '/import-kaggle') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to import from Kaggle.')
      checkOrigin(req)
      return sendJson(res, 202, service.startKaggle(projectId, await readJson(req)))
    }
    if (rest === '/migrate-linked') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to copy a linked folder into this project.')
      checkOrigin(req)
      return sendJson(res, 202, service.migrateLinked(projectId, await readJson(req)))
    }
    if (rest === '/derive') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to create a processed dataset.')
      checkOrigin(req)
      return sendJson(res, 202, service.startDerived(projectId, await readJson(req)))
    }
    if (rest === '/merge') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to merge datasets.')
      checkOrigin(req)
      return sendJson(res, 200, service.mergeDatasets(projectId, await readJson(req)))
    }
    if (rest === '/jobs') {
      if (req.method === 'GET') return sendJson(res, 200, service.listJobs(projectId))
      throw new ProjectError(405, 'Use GET to list import jobs.')
    }
    const jobAction = /^\/jobs\/([^/]+)\/(cancel|retry)$/.exec(rest)
    if (jobAction) {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST for job actions.')
      checkOrigin(req)
      const jobId = decodeURIComponent(jobAction[1])
      if (jobAction[2] === 'cancel') return sendJson(res, 200, service.cancel(projectId, jobId))
      return sendJson(res, 202, service.retry(projectId, jobId))
    }
    const fileThumb = /^\/([^/]+)\/files\/([^/]+)\/thumb$/.exec(rest)
    if (fileThumb) {
      if (req.method !== 'GET') throw new ProjectError(405, 'Use GET to read a dataset thumbnail.')
      const { absPath, file } = service.getDatasetFilePath(projectId, decodeURIComponent(fileThumb[1]), decodeURIComponent(fileThumb[2]))
      if (file.kind !== 'image') throw new ProjectError(404, 'Thumbnails are only available for images.')
      const mime = IMAGE_MIME[path.extname(absPath).toLowerCase()] ?? 'application/octet-stream'
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      })
      createReadStream(absPath).pipe(res)
      return
    }
    const fileBatchAction = /^\/([^/]+)\/files\/(delete|batch-rename|transfer)$/.exec(rest)
    if (fileBatchAction) {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST for dataset file actions.')
      checkOrigin(req)
      const datasetId = decodeURIComponent(fileBatchAction[1])
      const action = fileBatchAction[2]
      if (action === 'delete') return sendJson(res, 200, await service.deleteDatasetFiles(projectId, datasetId, await readJson(req)))
      if (action === 'batch-rename') return sendJson(res, 200, service.batchRenameDatasetFiles(projectId, datasetId, await readJson(req)))
      return sendJson(res, 200, service.transferDatasetFiles(projectId, datasetId, await readJson(req)))
    }
    const fileSingle = /^\/([^/]+)\/files\/([^/]+)$/.exec(rest)
    if (fileSingle) {
      if (req.method !== 'PATCH') throw new ProjectError(405, 'Use PATCH to rename a dataset file.')
      checkOrigin(req)
      return sendJson(res, 200, service.renameDatasetFile(projectId, decodeURIComponent(fileSingle[1]), decodeURIComponent(fileSingle[2]), await readJson(req)))
    }
    const filesMatch = /^\/([^/]+)\/files$/.exec(rest)
    if (filesMatch) {
      if (req.method !== 'GET') throw new ProjectError(405, 'Use GET to list dataset files.')
      return sendJson(res, 200, service.listFiles(projectId, decodeURIComponent(filesMatch[1])))
    }
    const yoloMatch = /^\/([^/]+)\/yolo-labels\/(preview|apply)$/.exec(rest)
    if (yoloMatch) {
      const datasetId = decodeURIComponent(yoloMatch[1])
      if (yoloMatch[2] === 'preview') {
        if (req.method !== 'GET') throw new ProjectError(405, 'Use GET to preview YOLO labels.')
        return sendJson(res, 200, await service.previewYoloLabels(projectId, datasetId))
      }
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to apply YOLO labels.')
      checkOrigin(req)
      return sendJson(res, 200, await service.applyYoloLabels(projectId, datasetId, await readJson(req)))
    }
    const single = /^\/([^/]+)$/.exec(rest)
    if (single) {
      const datasetId = decodeURIComponent(single[1])
      if (req.method === 'PATCH') {
        checkOrigin(req)
        return sendJson(res, 200, service.renameDataset(projectId, datasetId, await readJson(req)))
      }
      if (req.method === 'DELETE') {
        checkOrigin(req)
        await service.removeDataset(projectId, datasetId, busyReason?.(projectId))
        return sendJson(res, 200, {})
      }
      throw new ProjectError(405, 'Method not allowed.')
    }
    throw new ProjectError(404, 'Unknown dataset request.')
  }

  function handler(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const isDataset = /^\/api\/projects\/[^/]+\/datasets(\/|$)/.test(url.pathname)
    const isKaggle = url.pathname.startsWith('/api/kaggle/')
    if (!isDataset && !isKaggle) return next()
    void handle(req, res, url).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ProjectError || error instanceof ImageRequestError) {
        return sendJson(res, error.status, { error: error.message })
      }
      console.error('Dataset request failed', error)
      sendJson(res, 500, { error: 'The dataset request failed.' })
    })
  }

  return { handler, close: service.close }
}

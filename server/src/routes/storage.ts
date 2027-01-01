import { randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream, mkdirSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { ImageRequestError } from '../ProjectImages.ts'
import { ProjectError } from '../ProjectRepository.ts'
import type { StorageService } from '../StorageService.ts'
import { WorkspaceError } from '../Workspace.ts'
import type { WorkspaceHost } from '../WorkspaceHost.ts'
import { assertSameOrigin, isOwnPage, sendJson, type Routes } from './http.ts'

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024 * 1024 // 10 GiB cap

// Storage usage, safe workspace relocation and portable project archive routes (Plan 19.3 / 17.5).
export function storageManagementRoutes(host: WorkspaceHost, service: StorageService): Routes {
  const checkOrigin = (req: IncomingMessage) => assertSameOrigin(req, 'Make storage changes from the app.')

  async function saveUpload(req: IncomingMessage, targetFile: string) {
    mkdirSync(path.dirname(targetFile), { recursive: true, mode: 0o700 })
    const writer = createWriteStream(targetFile, { flags: 'wx', mode: 0o600 })
    let bytes = 0
    try {
      for await (const chunk of req.iterator({ destroyOnReturn: false })) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        bytes += buf.length
        if (bytes > MAX_UPLOAD_BYTES) throw new ProjectError(413, 'Portable archive exceeds the 10 GiB limit.')
        if (!writer.write(buf)) {
          await new Promise<void>((resolve, reject) => {
            writer.once('drain', resolve)
            writer.once('error', reject)
          })
        }
      }
      await new Promise<void>((resolve, reject) => {
        writer.once('error', reject)
        writer.end(() => resolve())
      })
    } catch (error) {
      writer.destroy()
      rmSync(targetFile, { force: true })
      throw error
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse, url: URL) {
    if (!isOwnPage(req)) throw new ProjectError(403, 'Open the app on this computer.')

    if (url.pathname === '/api/storage/summary') {
      if (req.method !== 'GET') throw new ProjectError(405, 'Use GET for storage summary.')
      return sendJson(res, 200, service.usageSummary())
    }

    if (url.pathname === '/api/storage/move-workspace') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to move the workspace.')
      checkOrigin(req)
      return sendJson(res, 200, await service.moveWorkspace())
    }

    const exportMatch = /^\/api\/projects\/([^/]+)\/portable-archive$/.exec(url.pathname)
    if (exportMatch) {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to build a portable archive.')
      checkOrigin(req)
      return sendJson(res, 200, await service.buildPortableArchive(decodeURIComponent(exportMatch[1])))
    }

    const downloadMatch = /^\/api\/projects\/portable-archive\/([^/]+)\/download$/.exec(url.pathname)
    if (downloadMatch) {
      if (req.method !== 'GET') throw new ProjectError(405, 'Use GET to download a portable archive.')
      const entry = service.getArchive(decodeURIComponent(downloadMatch[1]))
      if (!entry) throw new ProjectError(404, 'This portable archive download has expired. Export it again.')
      let size: number
      try { size = statSync(entry.filePath).size } catch {
        throw new ProjectError(404, 'This archive file is no longer available.')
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

    if (url.pathname === '/api/projects/import-portable-archive') {
      if (req.method !== 'POST') throw new ProjectError(405, 'Use POST to import a portable archive.')
      checkOrigin(req)
      const tempZip = path.join(host.config().workspaceRoot, 'staging', `upload-${randomUUID()}.zip`)
      try {
        await saveUpload(req, tempZip)
        return sendJson(res, 200, await service.importPortableArchive(tempZip))
      } finally {
        rmSync(tempZip, { force: true })
      }
    }

    throw new ProjectError(404, 'Unknown storage request.')
  }

  function handler(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const match =
      url.pathname === '/api/storage/summary' ||
      url.pathname === '/api/storage/move-workspace' ||
      url.pathname === '/api/projects/import-portable-archive' ||
      /^\/api\/projects\/[^/]+\/portable-archive$/.test(url.pathname) ||
      /^\/api\/projects\/portable-archive\/[^/]+\/download$/.test(url.pathname)
    if (!match) return next()
    void handle(req, res, url).catch((error: unknown) => {
      if (res.destroyed) return
      if (error instanceof ProjectError || error instanceof ImageRequestError || error instanceof WorkspaceError) {
        return sendJson(res, error.status, { error: error.message })
      }
      console.error('Storage request failed', error)
      sendJson(res, 500, { error: 'The storage request failed.' })
    })
  }

  return { handler, close: service.close }
}

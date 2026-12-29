import { closeSync, openSync, rmSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { defaultRunner, type Runner } from '../process.ts'
import { ImageRequestError, runImageModule } from '../ProjectImages.ts'
import { ProjectError, ProjectRepository } from '../ProjectRepository.ts'
import { isOwnPage, sendJson, type Routes } from './http.ts'

// POST /api/system/backup-db  opens the folder picker, then writes a copy of the database into the
//                             chosen folder -> {path: string | null} (null when cancelled)
// The page sends no path: the only destination is the one confirmed in the picker.

const two = (value: number) => String(value).padStart(2, '0')

export function backupName(now: Date) {
  return `scope-backup-${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}-` +
    `${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}.sqlite`
}

export function backupRoutes(
  projectRoot: string, databasePath: string, run: Runner = defaultRunner, now: () => Date = () => new Date(),
): Routes {
  let repository: ProjectRepository | undefined
  let picking = false

  async function backUp(): Promise<{ path: string | null }> {
    if (picking) throw new ImageRequestError(409, 'A folder picker is already open.')
    picking = true
    try {
      const folder = await runImageModule(projectRoot, run, ['file_manager.backup', 'pick'], { timeout: 610_000 })
      if (folder === null) return { path: null }
      if (typeof folder !== 'string' || !path.isAbsolute(folder)) {
        throw new ImageRequestError(502, 'The folder picker returned an invalid reply.')
      }
      if (!statSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
        throw new ImageRequestError(404, 'The chosen folder is not available.')
      }
      repository ??= new ProjectRepository(databasePath, { create: false })
      const file = path.join(folder, backupName(now()))
      try {
        // Claims the name, so nothing is ever overwritten. SQLite accepts an empty file.
        closeSync(openSync(file, 'wx', 0o600))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
          throw new ImageRequestError(409, 'A backup with this time already exists there. Try again.')
        }
        throw new ImageRequestError(403, 'The backup could not be written to that folder.')
      }
      try {
        repository.backupTo(file)
      } catch (error) {
        rmSync(file, { force: true })
        console.error('The database backup failed', error)
        throw new ImageRequestError(500, 'The backup could not be written. Check the free space in that folder.')
      }
      return { path: file }
    } finally {
      picking = false
    }
  }

  function handler(req: IncomingMessage, res: ServerResponse, next: () => void) {
    if (new URL(req.url ?? '/', 'http://localhost').pathname !== '/api/system/backup-db') return next()
    if (!isOwnPage(req)) return sendJson(res, 403, { error: 'Open the app on this computer to back up projects.' })
    if (req.method !== 'POST') return sendJson(res, 405, { error: 'Only POST is allowed.' })
    if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
      return sendJson(res, 403, { error: 'Start a backup from the app.' })
    }
    backUp().then(
      (reply) => sendJson(res, 200, reply),
      (error: unknown) => {
        if (error instanceof ImageRequestError || error instanceof ProjectError) return sendJson(res, error.status, { error: error.message })
        console.error('The database backup failed', error)
        sendJson(res, 500, { error: 'The backup failed.' })
      },
    )
  }

  function close() {
    repository?.close()
    repository = undefined
  }

  return { handler, close }
}

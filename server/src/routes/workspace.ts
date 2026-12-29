import { randomUUID } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import path from 'node:path'
import { workspaceApply, workspaceCreate, type WorkspaceCandidate } from '@scope/shared/workspaceSchema'
import { defaultWorkspace } from '../config.ts'
import { defaultRunner, type Runner } from '../process.ts'
import { ImageRequestError, runImageModule } from '../ProjectImages.ts'
import { ProjectError } from '../ProjectRepository.ts'
import {
  applyLocate, applyRestore, createWorkspace, defaultFree, examineLocate, examineRestore, makeWorkspaceFolder,
  WorkspaceError,
} from '../Workspace.ts'
import type { WorkspaceHost } from '../WorkspaceHost.ts'
import { isOwnPage, readJson, sendJson, type Routes } from './http.ts'

// GET  /api/workspace          WorkspaceStatus
// POST /api/workspace/retry    decides again -> WorkspaceStatus
// POST /api/workspace/locate   folder picker -> WorkspaceCandidate or {cancelled: true}
// POST /api/workspace/restore  file picker -> WorkspaceCandidate or {cancelled: true}
// POST /api/workspace/apply    {token, place?} -> WorkspaceStatus or {cancelled: true}
// POST /api/workspace/create   {place} -> WorkspaceStatus or {cancelled: true}
// The page never sends a path: only the system picker names one.

const cancelled = { cancelled: true }

export function workspaceRoutes(host: WorkspaceHost, run: Runner = defaultRunner): Routes {
  // Only the latest candidate is kept.
  let candidate: { token: string; kind: 'locate' | 'restore'; path: string } | undefined
  let busy = false

  async function pick(operation: string) {
    const chosen = await runImageModule(host.config().root, run, ['file_manager.backup', operation], { timeout: 610_000 })
    if (chosen === null) return null
    if (typeof chosen !== 'string' || !path.isAbsolute(chosen)) throw new ImageRequestError(502, 'The picker returned an invalid reply.')
    return chosen
  }

  // Where a new workspace goes, or null when the picker was cancelled.
  async function newFolder(place: 'default' | 'choose') {
    const config = host.config()
    if (config.workspaceFrom === 'environment') {
      throw new WorkspaceError(409, 'SCOPE_PROJECT_DB decides where the database is.')
    }
    if (place === 'default') {
      if (!defaultFree(config.root)) throw new WorkspaceError(409, 'The usual folder already holds a workspace.')
      return defaultWorkspace(config.root)
    }
    const parent = await pick('pick-place')
    return parent === null ? null : makeWorkspaceFolder(config, parent)
  }

  const refuseWhenOpen = () => {
    if (host.status().state === 'ready') throw new WorkspaceError(409, 'The workspace is already open.')
  }

  async function change(action: string, req: IncomingMessage): Promise<unknown> {
    refuseWhenOpen()
    const config = host.config()
    if (action === 'locate' || action === 'restore') {
      candidate = undefined
      if (action === 'locate' && config.workspaceFrom === 'environment') {
        throw new WorkspaceError(409, 'SCOPE_PROJECT_DB decides where the database is.')
      }
      const chosen = await pick(action === 'locate' ? 'pick-workspace' : 'pick-backup')
      if (chosen === null) return cancelled
      let shown = chosen
      let examined: ReturnType<typeof examineRestore>
      if (action === 'locate') {
        const found = examineLocate(config, chosen)
        shown = found.folder
        examined = found
      } else {
        examined = examineRestore(config, chosen)
      }
      const { same, projects, upgrades, target } = examined
      candidate = { token: randomUUID(), kind: action, path: shown }
      return { ...candidate, same, projects, upgrades, target } satisfies WorkspaceCandidate
    }
    if (action === 'apply') {
      const parsed = workspaceApply.safeParse(await readJson(req))
      if (!parsed.success || parsed.data.token !== candidate?.token) {
        throw new WorkspaceError(409, 'Choose the folder or backup again.')
      }
      const chosen = candidate.path
      if (candidate.kind === 'locate') return host.replace(() => applyLocate(host.config(), chosen))
      let folder = config.workspaceRoot
      if (examineRestore(config, chosen).target === 'new') {
        const made = await newFolder(parsed.data.place ?? 'choose')
        if (made === null) return cancelled
        folder = made
      }
      // A picker can stay open for minutes; another tab may have opened the workspace meanwhile.
      refuseWhenOpen()
      return host.replace(() => applyRestore(host.config(), chosen, folder))
    }
    const parsed = workspaceCreate.safeParse(await readJson(req))
    if (!parsed.success) throw new WorkspaceError(400, 'Choose where the new workspace goes.')
    const folder = await newFolder(parsed.data.place)
    if (folder === null) return cancelled
    refuseWhenOpen()
    return host.replace(() => createWorkspace(host.config(), folder))
  }

  async function handle(req: IncomingMessage, res: ServerResponse, action: string) {
    if (!isOwnPage(req)) throw new WorkspaceError(403, 'Open the app on this computer.')
    if (action === '' && req.method === 'GET') return sendJson(res, 200, host.status())
    if (req.method !== 'POST') throw new WorkspaceError(405, 'Method not allowed.')
    if (req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) {
      throw new WorkspaceError(403, 'Change the workspace from the app.')
    }
    if (action === 'retry') return sendJson(res, 200, host.retry())
    if (!['locate', 'restore', 'apply', 'create'].includes(action)) throw new WorkspaceError(404, 'There is nothing at this address.')
    if (busy) throw new WorkspaceError(409, 'A picker is already open.')
    busy = true
    try {
      sendJson(res, 200, await change(action, req))
    } finally {
      busy = false
    }
  }

  return {
    handler(req, res, next) {
      const { pathname } = new URL(req.url ?? '/', 'http://localhost')
      if (pathname !== '/api/workspace' && !pathname.startsWith('/api/workspace/')) return next()
      void handle(req, res, pathname.slice('/api/workspace/'.length)).catch((error: unknown) => {
        if (res.destroyed) return
        if (error instanceof WorkspaceError || error instanceof ImageRequestError || error instanceof ProjectError) {
          return sendJson(res, error.status, { error: error.message })
        }
        console.error('Workspace request failed', error)
        sendJson(res, 500, { error: 'The workspace could not be changed.' })
      })
    },
    close() {},
  }
}

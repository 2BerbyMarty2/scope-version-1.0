import type { IncomingMessage, ServerResponse } from 'node:http'
import { ProjectError } from '../ProjectRepository.ts'

// Shared HTTP guards and JSON helpers for Node-level route handlers.

export type Handler = (req: IncomingMessage, res: ServerResponse, next: () => void) => void

export interface Routes {
  handler: Handler
  close(): void | Promise<void>
}

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

// Whether the request names this computer. Another name that resolves here (DNS rebinding) is refused.
export function isLocalHost(req: IncomingMessage): boolean {
  return LOCAL_HOSTS.has((req.headers.host ?? '').replace(/:\d+$/, ''))
}

export function isOwnPage(req: IncomingMessage): boolean {
  if (!isLocalHost(req)) return false
  const site = req.headers['sec-fetch-site']
  return site === undefined || site === 'same-origin' || site === 'none'
}

export function hasSameOrigin(req: IncomingMessage): boolean {
  const host = req.headers.host
  if (!host) return false
  return req.headers.origin === `http://${host}` || req.headers.origin === `https://${host}`
}

export function assertSameOrigin(req: IncomingMessage, message = 'Make changes from the app.') {
  if (!hasSameOrigin(req)) throw new ProjectError(403, message)
}

export function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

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

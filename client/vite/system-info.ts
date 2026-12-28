import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import { DiagnosticsRunner } from '../../server/src/DiagnosticsRunner.ts'
import { SystemInspector } from '../../server/src/SystemInspector.ts'
import type { DiagnosticsPart } from '../../server/src/types.ts'

// Until the Fastify server exists, the dev (and preview) server answers the calls the Device page makes, using
// the server's SystemInspector (what a browser can't read) and DiagnosticsRunner (the computer_diagnostics
// Python module: load, disks, graphics, displays, installed packages and tools, ...):
//
//   GET /api/system/plan               what reading would do (the commands), without doing it
//   GET /api/system                    reads the system now (?refresh=1 to skip the short cache)
//   GET /api/diagnostics/plan          what a diagnostics report would run, per section, without running it
//   GET /api/diagnostics?part=quick    reads the quick sections of the report (?part=slow for the slow ones;
//                                      ?refresh=1 to skip the short cache)
//   GET /api/diagnostics/speed         times a small YOLO model on the processor and graphics card (several seconds,
//                                      so it is only called when the user asks; one at a time, never kept)
//
// Safety: the commands are fixed and nothing from the request reaches them. (`part` is one of two words; the
// report never includes cameras or private details, and the request can't ask for them.) Only requests from
// this machine's own page are answered: the Host has to be localhost, and a cross-site request (one the browser
// marks Sec-Fetch-Site: cross-site or same-site) is refused, so another website can't read this.
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])
const CACHE_MS = 30_000
const PARTS: readonly DiagnosticsPart[] = ['quick', 'slow']

export function isOwnPage(req: IncomingMessage): boolean {
  const host = (req.headers.host ?? '').replace(/:\d+$/, '')
  if (!LOCAL_HOSTS.has(host)) return false
  const site = req.headers['sec-fetch-site']
  return site === undefined || site === 'same-origin' || site === 'none'
}

export function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

const errorText = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback)

// One read at a time (Python can take a few seconds), and an answer is reused briefly.
class Kept<T> {
  private current: { at: number; promise: Promise<T> } | null = null

  get(read: () => Promise<T>, fresh: boolean): Promise<T> {
    if (!this.current || fresh || Date.now() - this.current.at > CACHE_MS) {
      const promise = read()
      this.current = { at: Date.now(), promise }
      promise.catch(() => {
        if (this.current?.promise === promise) this.current = null
      })
    }
    return this.current.promise
  }
}

export function systemInfo(options: { projectRoot: string; modelsDir: string }): Plugin {
  const inspector = new SystemInspector(options)
  const diagnostics = new DiagnosticsRunner({ projectRoot: options.projectRoot, modelsDir: options.modelsDir })
  // The speed test is never kept (the user asked for a new measurement), but two at once would only slow each other.
  let speed: ReturnType<DiagnosticsRunner['readSpeed']> | null = null
  const system = new Kept<Awaited<ReturnType<SystemInspector['readAll']>>>()
  const parts: Record<DiagnosticsPart, Kept<Awaited<ReturnType<DiagnosticsRunner['read']>>>> = { quick: new Kept(), slow: new Kept() }

  function answer<T>(res: ServerResponse, promise: Promise<T>, fallback: string) {
    promise.then(
      (body) => sendJson(res, 200, body),
      (e: unknown) => sendJson(res, 500, { error: errorText(e, fallback) }),
    )
  }

  function handler(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const path = url.pathname
    const known = ['/api/system', '/api/system/plan', '/api/diagnostics', '/api/diagnostics/plan', '/api/diagnostics/speed']
    if (!known.includes(path)) return next()
    if (req.method !== 'GET') return sendJson(res, 405, { error: 'Only GET is allowed.' })
    if (!isOwnPage(req)) return sendJson(res, 403, { error: 'Only this computer’s own page may ask.' })

    const fresh = url.searchParams.get('refresh') === '1'

    if (path === '/api/system/plan') return sendJson(res, 200, inspector.plan())
    if (path === '/api/system') return answer(res, system.get(() => inspector.readAll(), fresh), 'The system could not be read.')

    if (path === '/api/diagnostics/plan') return answer(res, diagnostics.plan(), 'The diagnostics plan could not be read.')

    if (path === '/api/diagnostics/speed') {
      if (!speed) {
        const running = diagnostics.readSpeed()
        speed = running
        const done = () => {
          if (speed === running) speed = null
        }
        running.then(done, done)
      }
      return answer(res, speed, 'The speed test could not run.')
    }

    const part = url.searchParams.get('part')
    if (part !== 'quick' && part !== 'slow') return sendJson(res, 400, { error: `part must be one of: ${PARTS.join(', ')}.` })
    return answer(res, parts[part].get(() => diagnostics.read(part), fresh), 'The diagnostics could not be read.')
  }

  return {
    name: 'scope-system-info',
    configureServer(server) {
      server.middlewares.use(handler)
    },
    configurePreviewServer(server) {
      server.middlewares.use(handler)
    },
  }
}

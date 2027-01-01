import { existsSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { defaultRunner, pythonCandidates, type Runner } from './process.ts'

type Operation = 'choose' | 'pick' | 'destination' | 'reveal' | 'list' | 'thumbnail' | 'image' | 'inspect'

export class ImageRequestError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

// Runs one of the Python image modules and gives back its value, or throws what went wrong.
// `describe` may word a failure the module reported.
export async function runImageModule(
  projectRoot: string, run: Runner, [module, ...args]: [string, ...string[]],
  options: { timeout: number; maxBuffer?: number; input?: string; signal?: AbortSignal; onErrorLine?: (line: string) => void },
  describe?: (reply: { step?: unknown; message?: unknown }) => string | undefined,
): Promise<unknown> {
  for (const python of pythonCandidates(projectRoot, process.platform)) {
    if (python.mustExist && !existsSync(python.file)) continue
    const result = await run(python.file, [...python.args, '-m', module, ...args],
      options.timeout, projectRoot, options.maxBuffer, options.input, options.signal, options.onErrorLine)
    if (!result.ok) {
      if (result.reason === 'not-found') continue
      throw new ImageRequestError(503, result.reason === 'timeout' ? 'The file operation timed out.' : 'The local image service could not complete the request.')
    }

    // Checked below.
    let reply: any
    try {
      reply = JSON.parse(result.stdout)
    } catch {
      throw new ImageRequestError(502, 'The local image service returned an invalid reply.')
    }
    if (reply?.status === 'ok') return reply.value
    const status = reply?.status === 'denied' ? 403 : reply?.status === 'missing' ? 404 : reply?.status === 'conflict' ? 409 : 422
    const message = typeof reply?.message === 'string' ? describe?.(reply) ?? reply.message : 'The file operation failed.'
    throw new ImageRequestError(status, message)
  }
  throw new ImageRequestError(503, 'Install Python to open project images.')
}

export function projectImages(projectRoot: string, run: Runner = defaultRunner) {
  return async (operation: Operation, root: string, argument = '', access = 'read', fingerprint = '', listing: { reviews?: unknown[]; anchor?: string; delta?: number; filter?: string; query?: string; recursive?: boolean } = {}): Promise<unknown> => {
    const value = await runImageModule(projectRoot, run, ['file_manager.project_images', operation, root, access, argument, fingerprint], {
      timeout: ['choose', 'pick', 'destination'].includes(operation) ? 610_000 : 12_000,
      maxBuffer: operation === 'image' ? 29 * 1024 * 1024 : undefined,
      input: operation === 'list' ? JSON.stringify(listing) : undefined,
    }) as any // checked below, per operation
    if (operation === 'inspect' && typeof value?.fingerprint === 'string' &&
      /^[a-f0-9]{64}$/.test(value.fingerprint) && Number.isSafeInteger(value.width) &&
      typeof value.sourceRevision === 'string' && Number.isSafeInteger(value.height) && value.width > 0 && value.height > 0) return value
    if (operation === 'reveal') return value
    if (operation === 'choose' && typeof value === 'string' && isAbsolute(value)) return value
    // Null means the picker was cancelled.
    if ((operation === 'pick' || operation === 'destination') && (value === null || (typeof value === 'string' && isAbsolute(value)))) return value
    if (operation === 'list' && Array.isArray(value?.images) && value.images.length <= 24 &&
      value.images.every((image: { name?: unknown; revision?: unknown } | null) =>
        typeof image?.name === 'string' && typeof image.revision === 'string' && 'review' in image &&
        ['reviewed', 'unreviewed', 'empty', 'check'].includes(String(image.review))) &&
      [value.total, value.matching, value.reviewed, value.needsCheck, value.offset].every((count) => Number.isSafeInteger(count) && count >= 0) &&
      Array.isArray(value.moved) && value.moved.every((entry: unknown) =>
        Array.isArray(entry) && Number.isSafeInteger(entry[0]) && typeof entry[1] === 'string') &&
      (value.next === null || Number.isSafeInteger(value.next)) &&
      (value.selectedIndex === null
        ? value.selected === null
        : Number.isSafeInteger(value.selectedIndex) && typeof value.selected?.name === 'string' && typeof value.selected.revision === 'string')) return value
    if ((operation === 'image' || operation === 'thumbnail') &&
      ['image/png', 'image/jpeg', 'image/webp'].includes(value?.mime) && typeof value.base64 === 'string') {
      return { mime: value.mime, bytes: Buffer.from(value.base64, 'base64') }
    }
    throw new ImageRequestError(502, 'The local image service returned an invalid reply.')
  }
}

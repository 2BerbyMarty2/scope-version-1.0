import { createHash } from 'node:crypto'
import { chmodSync, createReadStream, existsSync, linkSync, renameSync } from 'node:fs'
import { open, rm } from 'node:fs/promises'
import path from 'node:path'
import { downloadRequest, downloadSource, type Download, type DownloadSource } from '../../client/src/data/modelFilesSchema.ts'
import {
  catalogEntry, checkId, freeBytes, hasWeights, modelFolder, removeLeftovers, SPARE_BYTES, workFolder, type FreeBytes,
} from './ModelFiles.ts'
import { ImageRequestError } from './ProjectImages.ts'

// Downloads catalog models into models/<id>/, one at a time. What is fetched, how big it is and its
// checksum all come from model-info/<id>.json: the page only names the model. A file is built in a
// hidden folder and only moved into place once its size and SHA-256 are right.

export type Fetch = (url: string, init: { redirect: 'manual'; signal: AbortSignal }) => Promise<Response>

export interface DownloadOptions {
  fetch?: Fetch
  freeBytes?: FreeBytes
  // How long to wait for the next bytes before giving up.
  stallMs?: number
  // Whether this model is on its way to the Trash.
  removing?: (id: string) => boolean
}

const MAX_REDIRECTS = 5

// A reason that is already worded for the person.
class Failed extends Error {}

export function modelDownloads(projectRoot: string, options: DownloadOptions = {}) {
  const root = path.resolve(projectRoot)
  const modelsDir = path.join(root, 'models')
  const get: Fetch = options.fetch ?? ((url, init) => fetch(url, init))
  const free = options.freeBytes ?? freeBytes
  const stallMs = options.stallMs ?? 60_000

  const downloads = new Map<string, Download>()
  const queue: { entry: Download; source: DownloadSource }[] = []
  const controllers = new Map<string, AbortController>()
  let working: Promise<void> | undefined

  const busy = (id: string) => ['queued', 'downloading', 'verifying'].includes(downloads.get(id)?.state ?? '')

  const pump = () => {
    if (working) return
    const next = queue.shift()
    if (!next) return
    working = download(next.entry, next.source).finally(() => {
      working = undefined
      pump()
    })
  }

  async function download(entry: Download, source: DownloadSource) {
    const controller = new AbortController()
    controllers.set(entry.modelId, controller)
    const { signal } = controller
    let stall: ReturnType<typeof setTimeout> | undefined
    let stalled = false
    const stillWaiting = () => {
      clearTimeout(stall)
      stall = setTimeout(() => { stalled = true; controller.abort() }, stallMs)
    }
    let staging: string | undefined
    try {
      entry.state = 'downloading'
      const name = fileName(source.url)
      staging = await workFolder(modelsDir, '.download-')
      if (await free(modelsDir) < source.bytes + SPARE_BYTES) throw new Failed('There is not enough free disk space for this model.')
      signal.throwIfAborted()

      const file = path.join(staging, name)
      stillWaiting()
      const response = await follow(source.url, signal)
      const body = response.body
      if (!body) throw new Failed('The download server sent nothing.')
      const reader = body.getReader()
      const target = await open(file, 'wx', 0o644)
      try {
        for (;;) {
          stillWaiting()
          const { done, value } = await unlessAborted(reader.read(), signal)
          if (done) break
          if (entry.received + value.length > source.bytes) throw new Failed('The download is larger than expected, so it was stopped.')
          await target.writeFile(value)
          entry.received += value.length
        }
      } finally {
        reader.cancel().catch(() => {})
        await target.close()
      }
      clearTimeout(stall)
      if (entry.received !== source.bytes) throw new Failed('The download ended before the whole file had arrived.')

      entry.state = 'verifying'
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(file, { signal })) hash.update(chunk)
      if (hash.digest('hex') !== source.sha256) throw new Failed('The downloaded file does not match its checksum, so it was discarded.')

      // Nothing is awaited between this check and the file being in place, so a cancel can't come in between.
      signal.throwIfAborted()
      install(entry.modelId, staging, name)
      entry.state = 'complete'
    } catch (error) {
      if (signal.aborted && !stalled) {
        entry.state = 'cancelled'
      } else {
        entry.state = 'failed'
        entry.error = stalled ? 'The download stopped receiving data.'
          : error instanceof Failed || error instanceof ImageRequestError ? error.message
          : (error as NodeJS.ErrnoException).code === 'ENOSPC' ? 'The disk is full.'
          : 'The download failed. Check the internet connection and try again.'
      }
    } finally {
      clearTimeout(stall)
      controllers.delete(entry.modelId)
      if (staging) await rm(staging, { recursive: true, force: true }).catch((error) => console.error('A partial download could not be removed', error))
    }
  }

  // Redirects are followed by hand, so that every hop is known to be https.
  async function follow(url: string, signal: AbortSignal): Promise<Response> {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const response = await unlessAborted(get(url, { redirect: 'manual', signal }), signal)
      if (response.status === 200) return response
      response.body?.cancel().catch(() => {})
      const location = response.headers.get('location')
      if (response.status < 300 || response.status >= 400 || !location) {
        throw new Failed(`The download server answered with status ${response.status}.`)
      }
      const next = new URL(location, url)
      if (next.protocol !== 'https:') throw new Failed('The download was redirected to an address that is not secure.')
      url = next.href
    }
    throw new Failed('The download was redirected too many times.')
  }

  // Moves the verified file into place without ever replacing anything.
  function install(id: string, staging: string, name: string) {
    const folder = modelFolder(modelsDir, id)
    if (!folder) {
      chmodSync(staging, 0o755)
      renameSync(staging, path.join(modelsDir, id))
      return
    }
    const exists = () => new Failed('This model already has weights, so the download was discarded.')
    const target = path.join(folder, name)
    if (hasWeights(folder)) throw exists()
    try {
      // A link, unlike a rename, fails when the name is taken.
      linkSync(path.join(staging, name), target)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') throw exists()
      // Some disks have no links.
      if (existsSync(target)) throw exists()
      renameSync(path.join(staging, name), target)
    }
  }

  return {
    busy,

    list: (): Download[] => [...downloads.values()].map((entry) => ({ ...entry })),

    // Starts a download, or queues it behind the one that is going on. Asking again while it waits or runs changes nothing.
    start(input: unknown): Download {
      const parsed = downloadRequest.safeParse(input)
      if (!parsed.success) throw new ImageRequestError(400, 'Choose a model to download.')
      const id = parsed.data.modelId
      if (busy(id)) return { ...downloads.get(id)! }

      const info = catalogEntry(root, id)
      if (!info) throw new ImageRequestError(404, 'This model is not in the catalog.')
      const source = downloadSource.safeParse(info.download)
      if (!source.success) throw new ImageRequestError(409, 'This model can\'t be downloaded from the app.')
      fileName(source.data.url)
      if (options.removing?.(id)) throw new ImageRequestError(409, 'This model is being removed.')
      const folder = modelFolder(modelsDir, id)
      if (folder && hasWeights(folder)) throw new ImageRequestError(409, 'This model is already downloaded.')

      const entry: Download = { modelId: id, state: 'queued', received: 0, total: source.data.bytes, error: null }
      downloads.delete(id)
      downloads.set(id, entry)
      queue.push({ entry, source: source.data })
      pump()
      return { ...entry }
    },

    cancel(id: string): Download {
      checkId(id)
      const entry = downloads.get(id)
      if (!entry) throw new ImageRequestError(404, 'There is no download of this model.')
      if (!busy(id)) throw new ImageRequestError(409, 'This download is not running any more.')
      const waiting = queue.findIndex((item) => item.entry === entry)
      if (waiting >= 0) queue.splice(waiting, 1)
      else controllers.get(id)?.abort()
      entry.state = 'cancelled'
      return { ...entry }
    },

    // Drops a finished download from the list.
    forget(id: string) {
      if (!busy(id)) downloads.delete(id)
    },

    cleanUp: () => removeLeftovers(modelsDir),

    // Resolves when nothing is downloading or waiting.
    async idle() {
      while (working) await working
    },

    stop() {
      for (const item of queue.splice(0)) item.entry.state = 'cancelled'
      for (const controller of controllers.values()) controller.abort()
    },
  }
}

// The name the file gets in the model's folder: the last part of the address.
function fileName(url: string): string {
  const name = new URL(url).pathname.split('/').pop() ?? ''
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,100}\.pt$/.test(name)) {
    throw new ImageRequestError(409, 'This model can\'t be downloaded from the app.')
  }
  return name
}

// The answer of `promise`, or the abort if that comes first.
function unlessAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason)
    if (signal.aborted) abort()
    else signal.addEventListener('abort', abort, { once: true })
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort))
  })
}

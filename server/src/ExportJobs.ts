import { randomUUID } from 'node:crypto'
import { readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import type { ExportJob, ExportJobKind } from '@scope/shared/datasetSchema'
import { ImageRequestError } from './ProjectImages.ts'

export type ExportWork = (
  onProgress: (progress: { phase?: string; done: number; total: number }) => void, signal: AbortSignal,
) => Promise<unknown>

const active = (job: ExportJob) => job.state === 'running' || job.state === 'cancelling'
const FAILED: Record<ExportJobKind, string> = {
  dataset: 'The export failed.',
  preprocess: 'Preprocessing failed.',
  delivery: 'The output export failed.',
}

// Dataset exports and whole-folder preprocessing runs, which go on after the request that started them.
// Kept in memory: one at a time across both kinds, and the last few finished ones.
export function exportJobs(keep = 20) {
  // Oldest first.
  const jobs = new Map<string, { job: ExportJob; stop: AbortController; done: Promise<void> }>()
  let closed = false

  const all = () => [...jobs.values()]

  function find(id: string) {
    const entry = jobs.get(id)
    if (!entry) throw new ImageRequestError(404, 'This job is no longer known. The server may have restarted.')
    return entry
  }

  // Throws when nothing new may start. Call it before preparing a job.
  function assertFree() {
    if (closed) throw new ImageRequestError(503, 'The server is stopping.')
    if (all().some((entry) => active(entry.job))) {
      throw new ImageRequestError(409, 'Another export or folder preprocessing run is going on. Wait for it to finish, or cancel it.')
    }
  }

  function start(projectId: string, kind: ExportJobKind, work: ExportWork): ExportJob {
    assertFree()
    const job: ExportJob = {
      id: randomUUID(), projectId, kind, state: 'running', phase: null, done: 0, total: 0,
      result: null, error: null, startedAt: new Date().toISOString(), finishedAt: null,
    }
    const stop = new AbortController()
    const done = (async () => {
      try {
        job.result = await work((progress) => {
          job.phase = progress.phase ?? null
          job.done = progress.done
          job.total = progress.total
        }, stop.signal)
        // Also after a cancel that came too late: what was written is there.
        job.state = 'completed'
      } catch (error) {
        if (stop.signal.aborted) {
          job.state = 'cancelled'
        } else {
          if (!(error instanceof ImageRequestError)) console.error(FAILED[kind], error)
          job.error = error instanceof ImageRequestError ? error.message : FAILED[kind]
          job.state = 'failed'
        }
      }
      job.finishedAt = new Date().toISOString()
    })()
    jobs.set(job.id, { job, stop, done })
    const finished = all().filter((entry) => !active(entry.job))
    for (const entry of finished.slice(0, Math.max(0, finished.length - keep))) jobs.delete(entry.job.id)
    return job
  }

  // Newest first.
  const list = (projectId: string) => all().map((entry) => entry.job).filter((job) => job.projectId === projectId).reverse()
  const get = (id: string) => find(id).job
  const busy = (projectId: string) => all().some((entry) => entry.job.projectId === projectId && active(entry.job))

  function cancel(id: string) {
    const { job, stop } = find(id)
    if (job.state === 'running') {
      job.state = 'cancelling'
      stop.abort()
    }
    return job
  }

  // Stops what is running and waits for its program to end.
  async function close() {
    closed = true
    for (const entry of all()) if (active(entry.job)) cancel(entry.job.id)
    await Promise.all(all().map((entry) => entry.done))
  }

  return { assertFree, start, list, get, cancel, busy, close }
}

// The Python writers build in a hidden folder and remove it themselves, also when told to stop. A program
// that was killed outright (as stopping one is on Windows) can't, so what appeared during a run that was
// stopped or broke off is removed here. Call it only once the program has ended.
export async function removingStaging<T>(
  destination: string, prefix: '.scope-export-' | '.scope-batch-' | '.scope-delivery-', signal: AbortSignal | undefined, work: () => Promise<T>,
): Promise<T> {
  const staged = async () => (await readdir(destination).catch(() => [])).filter((name) => name.startsWith(prefix))
  const before = new Set(await staged())
  try {
    return await work()
  } catch (error) {
    // 503 is a program that died or took too long; any other failure is one it reported, after cleaning up.
    if (signal?.aborted || (error instanceof ImageRequestError && error.status === 503)) {
      for (const name of await staged()) {
        if (!before.has(name)) await rm(path.join(destination, name), { recursive: true, force: true }).catch(() => {})
      }
    }
    throw error
  }
}

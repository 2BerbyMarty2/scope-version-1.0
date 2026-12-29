import { useEffect, useRef, useState } from 'react'
import type { ExportJob, ExportJobKind } from '@scope/shared/datasetSchema'

// A job that ended this long ago is still shown when the page is opened again.
const RECENT = 10 * 60_000

const isActive = (job: ExportJob) => job.state === 'running' || job.state === 'cancelling'

class RequestError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/api/exports/${path}`, options)
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new RequestError(response.status, 'The local image service is unavailable.')
  }
  const body = await response.json()
  if (!response.ok) throw new RequestError(response.status, body.error ?? 'The request failed.')
  return body
}

const message = (failure: unknown) => failure instanceof Error ? failure.message : 'The request failed.'

// The project's dataset export or folder preprocessing job. It runs in the server, so leaving the page
// doesn't stop it: coming back picks it up again, and it is polled while it goes on.
export function useExportJob<Result>(projectId: string, kind: ExportJobKind, onCompleted?: () => void) {
  const [job, setJob] = useState<ExportJob<Result>>()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  // Counts failed polls, so that one is followed by another.
  const [retry, setRetry] = useState(0)
  const completed = useRef(onCompleted)
  completed.current = onCompleted
  const running = !!job && isActive(job)

  function show(next: ExportJob<Result>) {
    setJob(next)
    if (next.state === 'completed') completed.current?.()
  }

  useEffect(() => {
    let current = true
    setJob(undefined)
    setError('')
    request<ExportJob<Result>[]>(`jobs?${new URLSearchParams({ project: projectId })}`).then((list) => {
      const latest = list.find((entry) => entry.kind === kind)
      if (!current || !latest || (!isActive(latest) && Date.now() - Date.parse(latest.finishedAt!) > RECENT)) return
      // One started meanwhile wins.
      setJob((now) => now ?? latest)
      if (latest.state === 'completed') completed.current?.()
    }).catch(() => { /* Starting one will say what is wrong. */ })
    return () => { current = false }
  }, [projectId, kind])

  useEffect(() => {
    if (!job || !isActive(job)) return
    let current = true
    const timer = setTimeout(() => {
      request<ExportJob<Result>>(`jobs/${job.id}`).then((next) => {
        if (!current) return
        setError('')
        show(next)
      }).catch((failure: unknown) => {
        if (!current) return
        setError(message(failure))
        if (failure instanceof RequestError && failure.status === 404) setJob(undefined)
        else setRetry((count) => count + 1)
      })
    }, 500)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [job, retry])

  // Gives back the status of a refusal, if it was refused.
  async function start(path: 'jobs' | 'folder-runs' | 'deliveries', body: unknown): Promise<number | undefined> {
    setStarting(true)
    setError('')
    setJob(undefined)
    try {
      show(await request<ExportJob<Result>>(path, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      }))
    } catch (failure) {
      setError(message(failure))
      return failure instanceof RequestError ? failure.status : undefined
    } finally {
      setStarting(false)
    }
  }

  function cancel() {
    if (!job) return
    request<ExportJob<Result>>(`jobs/${job.id}/cancel`, { method: 'POST' }).then(show, (failure: unknown) => setError(message(failure)))
  }

  return { job, running, starting, error, start, cancel }
}

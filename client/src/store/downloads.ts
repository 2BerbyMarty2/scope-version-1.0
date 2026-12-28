import { useEffect } from 'react'
import { create } from 'zustand'
import type { Download } from '../data/modelFilesSchema'
import type { Model } from '../types'

export async function modelRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/models' + path, {
    method,
    headers: method === 'GET' ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const isJson = response.headers.get('content-type')?.includes('application/json')
  if (!isJson && !(response.ok && response.status === 204)) {
    throw new Error('Model files are unavailable. Run S.C.O.P.E. with its local server.')
  }
  const data = isJson ? await response.json() : undefined
  if (!response.ok) throw new Error(data?.error ?? 'The model request failed.')
  return data as T
}

const message = (error: unknown) => (error instanceof Error ? error.message : 'The model request failed.')

export const isActive = (d: Download | undefined) =>
  d?.state === 'queued' || d?.state === 'downloading' || d?.state === 'verifying'

// Binary megabytes, as the catalog's sizes are.
export const formatBytes = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`

export const percent = (d: Download) => (d.total > 0 ? Math.min(100, Math.floor((d.received / d.total) * 100)) : 0)

interface DownloadsState {
  downloads: Record<string, Download>
  // Why the last start or cancel of a model didn't work.
  errors: Record<string, string>
  // Models whose download finished while this page was open.
  finished: Record<string, true>
  // Models removed since this page loaded. The list of folders is only read again on a reload.
  removed: Record<string, true>
  loaded: boolean
  // Set while progress can't be read.
  stale: boolean
  refresh: () => Promise<void>
  start: (modelId: string, total: number) => Promise<void>
  cancel: (modelId: string) => Promise<void>
  markRemoved: (modelId: string) => void
}

let timer: ReturnType<typeof setTimeout> | undefined
// Only the newest reply counts, so a slow one can't bring back an older state.
let latest = 0

export const useDownloadsStore = create<DownloadsState>()((set, get) => {
  // Asks again only while something is queued, downloading or being checked.
  function schedule() {
    clearTimeout(timer)
    if (Object.values(get().downloads).some(isActive)) {
      timer = setTimeout(() => void get().refresh(), get().stale ? 4000 : 1000)
    }
  }

  const without = <T>(record: Record<string, T>, key: string) => {
    const next = { ...record }
    delete next[key]
    return next
  }

  return {
    downloads: {},
    errors: {},
    finished: {},
    removed: {},
    loaded: false,
    stale: false,
    refresh: async () => {
      const request = ++latest
      try {
        const list = await modelRequest<Download[]>('/downloads')
        if (request !== latest) return
        set((state) => {
          const finished = { ...state.finished }
          for (const d of list) {
            if (d.state === 'complete' && isActive(state.downloads[d.modelId])) finished[d.modelId] = true
          }
          return { downloads: Object.fromEntries(list.map((d) => [d.modelId, d])), finished, loaded: true, stale: false }
        })
      } catch {
        if (request !== latest) return
        set({ loaded: true, stale: true })
      }
      schedule()
    },
    start: async (modelId, total) => {
      const before = get().downloads[modelId]
      // Shown as queued at once, which also stops a second press.
      latest++
      set((state) => ({
        downloads: { ...state.downloads, [modelId]: { modelId, state: 'queued', received: 0, total, error: null } },
        errors: without(state.errors, modelId),
        removed: without(state.removed, modelId),
      }))
      try {
        await modelRequest('/downloads', 'POST', { modelId })
      } catch (error) {
        set((state) => ({
          downloads: before ? { ...state.downloads, [modelId]: before } : without(state.downloads, modelId),
          errors: { ...state.errors, [modelId]: message(error) },
        }))
      }
      await get().refresh()
    },
    cancel: async (modelId) => {
      set((state) => ({ errors: without(state.errors, modelId) }))
      try {
        await modelRequest('/downloads/' + encodeURIComponent(modelId), 'DELETE')
      } catch (error) {
        set((state) => ({ errors: { ...state.errors, [modelId]: message(error) } }))
      }
      await get().refresh()
    },
    markRemoved: (modelId) =>
      set((state) => ({
        removed: { ...state.removed, [modelId]: true },
        downloads: without(state.downloads, modelId),
        finished: without(state.finished, modelId),
      })),
  }
})

let asked = false

// What is happening to one model's weights, if anything worth showing.
export function useTransfer(model: Model): Download | undefined {
  // The first use after a page load picks up downloads the server already has.
  useEffect(() => {
    if (asked) return
    asked = true
    void useDownloadsStore.getState().refresh()
  }, [])

  return useDownloadsStore((s) => {
    const download = s.downloads[model.id]
    if (!download) return undefined
    if (isActive(download)) return download
    if (model.status === 'downloaded') return undefined
    // In dev the page reloads once the file lands, so a "complete" found after a load with no
    // weights on disk is left over from a model removed since.
    if (download.state === 'complete' && import.meta.env.DEV && !s.finished[model.id]) return undefined
    return download
  })
}

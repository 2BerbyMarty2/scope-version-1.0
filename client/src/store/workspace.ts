import { create } from 'zustand'
import {
  workspaceCandidate, workspaceStatus, type WorkspaceCandidate, type WorkspaceStatus,
} from '@scope/shared/workspaceSchema'

interface WorkspaceState {
  // null until known. Anything the server doesn't answer properly counts as unknown, and the app shows as usual.
  status: WorkspaceStatus | null
  candidate: WorkspaceCandidate | null
  busy: boolean
  error: string
  check: () => Promise<void>
  retry: () => Promise<void>
  choose: (kind: 'locate' | 'restore') => Promise<void>
  apply: (place?: 'default' | 'choose') => Promise<void>
  createWorkspace: (place: 'default' | 'choose') => Promise<void>
  dismiss: () => void
}

async function request(action = '', body?: unknown): Promise<unknown> {
  const response = await fetch('/api/workspace' + action, body === undefined ? undefined : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  const data = await response.json()
  if (!response.ok) throw new Error(data.error ?? 'The workspace request failed.')
  return data
}

export const useWorkspaceStore = create<WorkspaceState>()((set, get) => {
  async function act(action: () => Promise<void>) {
    if (get().busy) return
    set({ busy: true, error: '' })
    try {
      await action()
    } catch (error) {
      set({ error: error instanceof Error ? error.message : 'The workspace request failed.' })
    } finally {
      set({ busy: false })
    }
  }

  // Once the workspace is open, a reload clears every store of what it held before.
  function opened(reply: unknown) {
    const parsed = workspaceStatus.safeParse(reply)
    if (!parsed.success) return
    if (parsed.data.state === 'ready') window.location.reload()
    else set({ status: parsed.data, candidate: null, error: parsed.data.message })
  }

  return {
    status: null,
    candidate: null,
    busy: false,
    error: '',
    check: async () => {
      try {
        const parsed = workspaceStatus.safeParse(await request())
        if (parsed.success) set({ status: parsed.data })
      } catch {
        // An older server, or none: the app says so itself.
      }
    },
    retry: () => act(async () => opened(await request('/retry', {}))),
    choose: (kind) => act(async () => {
      const parsed = workspaceCandidate.safeParse(await request('/' + kind, {}))
      set({ candidate: parsed.success ? parsed.data : null })
    }),
    apply: (place) => act(async () => {
      const token = get().candidate?.token
      if (token) opened(await request('/apply', { token, place }))
    }),
    createWorkspace: (place) => act(async () => opened(await request('/create', { place }))),
    dismiss: () => set({ candidate: null, error: '' }),
  }
})

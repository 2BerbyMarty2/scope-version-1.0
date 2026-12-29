import { create } from 'zustand'
import { useWorkspaceStore } from './workspace'
import type { ProjectInput } from '@scope/shared/projectSchema'
import type { Project } from '@scope/shared/types'

interface ProjectsState {
  projects: Project[]
  ready: boolean
  error: string
  load: () => Promise<void>
  createProject: (input: ProjectInput) => Promise<boolean>
  updateProject: (id: string, changes: Partial<ProjectInput>) => Promise<boolean>
  deleteProject: (id: string) => Promise<boolean>
  importProjects: (records: Project[]) => Promise<{ imported: number; skipped: string[] } | undefined>
}

export async function projectRequest<T>(path = '', method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/projects' + path, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Project storage is unavailable. Run S.C.O.P.E. with its local server.')
  }
  const data = await response.json()
  // The workspace went away: the app shows what can be done about it.
  if (response.status === 503 && data.code === 'workspace') void useWorkspaceStore.getState().check()
  if (!response.ok) throw new Error(data.error ?? 'The project request failed.')
  return data
}

export function browserProjects(): Project[] {
  try {
    const saved = JSON.parse(localStorage.getItem('scope-projects') ?? 'null')
    if (!Array.isArray(saved?.state?.projects) || saved.version > 3) return []
    return saved.state.projects.map((project: Project) => ({ ...project, modelIds: project.modelIds ?? [], directories: project.directories ?? [] }))
  } catch {
    return []
  }
}

export const useProjectsStore = create<ProjectsState>()((set) => {
  let pending = Promise.resolve()
  function perform<T>(action: () => Promise<T>): Promise<T | undefined> {
    const result = pending.then(action).then((value) => {
      set({ error: '' })
      return value
    }).catch((error: unknown) => {
      set({ error: error instanceof Error ? error.message : 'The project request failed.' })
      return undefined
    })
    pending = result.then(() => {})
    return result
  }

  return {
    projects: [],
    ready: false,
    error: '',
    load: async () => {
      await perform(async () => set({ projects: await projectRequest<Project[]>(), ready: true }))
    },
    createProject: async (input) => !!await perform(async () => {
      const project = await projectRequest<Project>('', 'POST', input)
      set((state) => ({ projects: [...state.projects, project] }))
      return true
    }),
    updateProject: async (id, changes) => !!await perform(async () => {
      const project = await projectRequest<Project>('/' + encodeURIComponent(id), 'PATCH', changes)
      set((state) => ({ projects: state.projects.map((entry) => entry.id === id ? project : entry) }))
      return true
    }),
    deleteProject: async (id) => !!await perform(async () => {
      await projectRequest('/' + encodeURIComponent(id), 'DELETE')
      set((state) => ({ projects: state.projects.filter((entry) => entry.id !== id) }))
      return true
    }),
    importProjects: (records) => perform(async () => {
      const result = await projectRequest<{ imported: number; skipped: string[] }>('/import', 'POST', records)
      set({ projects: await projectRequest<Project[]>(), ready: true })
      return result
    }),
  }
})

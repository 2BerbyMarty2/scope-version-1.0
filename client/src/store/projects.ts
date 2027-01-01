import { create } from 'zustand'
import type { ProjectInput } from '@scope/shared/projectSchema'
import type { Project } from '@scope/shared/types'
import { projectRequest } from '../api/projects'

export { projectRequest }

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

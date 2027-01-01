import { useEffect, useState } from 'react'
import { managedDirectoryId, managedDirectoryPath, type ManagedDataset } from '@scope/shared/managedDataSchema'
import type { Project, ProjectDirectory } from '@scope/shared/types'
import { projectRequest } from '../store/projects'

// Loads the project's managed datasets (Plan 17.2) so Editor, Dashboard, Export and Delivery
// can browse and export them alongside linked external directories with zero folder prompts.
export function useManagedDatasets(projectId: string, version = 0) {
  const [datasets, setDatasets] = useState<ManagedDataset[]>([])

  useEffect(() => {
    let active = true
    void projectRequest<ManagedDataset[]>(`/${encodeURIComponent(projectId)}/datasets`)
      .then((list) => { if (active) setDatasets(list) })
      .catch(() => { if (active) setDatasets([]) })
    return () => { active = false }
  }, [projectId, version])

  return datasets
}

// Presents managed datasets as ProjectDirectory-shaped entries so existing menus and pickers
// display them cleanly above linked external folders.
export function readableSources(project: Project, datasets: ManagedDataset[]): (ProjectDirectory & { label?: string; managed?: boolean })[] {
  const managed = datasets.map((ds) => ({
    id: managedDirectoryId(ds.id),
    path: ds.name,
    access: 'read' as const,
    label: ds.name,
    managed: true,
  }))
  const linked = project.directories
    .filter((d) => d.access === 'read' || d.access === 'both')
    .map((d) => ({ ...d, managed: false }))
  return [...managed, ...linked]
}

export function sourceStoragePath(source: ProjectDirectory & { managed?: boolean }): string {
  if (!source.managed) return source.path
  const dsId = source.id.replace(/^dataset:/, '')
  return managedDirectoryPath(dsId)
}

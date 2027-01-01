import { useCallback, useEffect, useState } from 'react'
import type { ImportJob, ManagedDataset } from '@scope/shared/managedDataSchema'
import type { Recipe } from '@scope/shared/recipe'
import { projectRequest } from '../../api/projects'

export const isImportJobActive = (job: ImportJob) => job.state === 'running' || job.state === 'cancelling'

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

// Loads and polls managed datasets, import/derivation jobs, and recipes for DataTab.
export function useProjectDataTab(projectId: string, onProjectsChanged?: () => void) {
  const [datasets, setDatasets] = useState<ManagedDataset[]>([])
  const [jobs, setJobs] = useState<ImportJob[]>([])
  const [recipes, setRecipes] = useState<Recipe[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const [dsList, jobList, recipeList] = await Promise.all([
        projectRequest<ManagedDataset[]>(`/${encodeURIComponent(projectId)}/datasets`),
        projectRequest<ImportJob[]>(`/${encodeURIComponent(projectId)}/datasets/jobs`),
        projectRequest<Recipe[]>(`/${encodeURIComponent(projectId)}/recipes`).catch(() => [] as Recipe[]),
      ])
      setDatasets(dsList)
      setJobs(jobList)
      setRecipes(recipeList)
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not load project data.')
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    setLoading(true)
    void refresh()
  }, [refresh])

  const hasActiveJob = jobs.some(isImportJobActive)
  useEffect(() => {
    if (!hasActiveJob) return
    const timer = setInterval(() => void refresh(), 750)
    return () => clearInterval(timer)
  }, [hasActiveJob, refresh])

  async function runAction(action: () => Promise<void>, fallback: string): Promise<boolean> {
    setError('')
    try {
      await action()
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : fallback)
      return false
    }
  }

  const cancelJob = (jobId: string) =>
    runAction(async () => {
      await projectRequest<ImportJob>(`/${encodeURIComponent(projectId)}/datasets/jobs/${encodeURIComponent(jobId)}/cancel`, 'POST', {})
      await refresh()
    }, 'Could not cancel the import.')

  const retryJob = (jobId: string) =>
    runAction(async () => {
      await projectRequest<ImportJob>(`/${encodeURIComponent(projectId)}/datasets/jobs/${encodeURIComponent(jobId)}/retry`, 'POST', {})
      await refresh()
    }, 'Could not retry the import.')

  const removeDataset = (datasetId: string) =>
    runAction(async () => {
      await projectRequest(`/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(datasetId)}`, 'DELETE')
      await refresh()
    }, 'Could not remove the dataset.')

  const renameDataset = (datasetId: string, name: string) =>
    runAction(async () => {
      await projectRequest(`/${encodeURIComponent(projectId)}/datasets/${encodeURIComponent(datasetId)}`, 'PATCH', { name })
      await refresh()
    }, 'Could not rename the dataset.')

  const deriveDataset = (sourceDatasetId: string, recipeId: string, recipeRevision: number, name: string) =>
    runAction(async () => {
      await projectRequest<ImportJob>(`/${encodeURIComponent(projectId)}/datasets/derive`, 'POST', {
        sourceDatasetId, recipeId, recipeRevision, name,
      })
      await refresh()
    }, 'Could not start creating processed dataset.')

  const migrateLinked = (directoryId: string, name: string, removeLink: boolean) =>
    runAction(async () => {
      await projectRequest<ImportJob>(`/${encodeURIComponent(projectId)}/datasets/migrate-linked`, 'POST', {
        directoryId, name, removeLink,
      })
      await refresh()
      if (removeLink) onProjectsChanged?.()
    }, 'Could not copy linked folder into this project.')

  return {
    datasets,
    jobs,
    recipes,
    loading,
    error,
    refresh,
    cancelJob,
    retryJob,
    removeDataset,
    renameDataset,
    deriveDataset,
    migrateLinked,
  }
}

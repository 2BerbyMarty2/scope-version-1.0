import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ExportJob } from '@scope/shared/datasetSchema'
import type { Run } from '@scope/shared/trainingSchema'
import type { Project } from '@scope/shared/types'
import { isTabVisible } from '@scope/shared/workflowSchema'
import { btnSecondary } from '../../styles'
import { modelName } from '../history/format'
import { trainingApi } from '../training/api'
import { isActive as isRunActive, STATE_LABELS } from '../training/runs'

const isExportActive = (job: ExportJob) => job.state === 'running' || job.state === 'cancelling'

const JOB_LABELS: Record<ExportJob['kind'], string> = {
  dataset: 'Dataset export',
  preprocess: 'Folder preprocessing',
  delivery: 'Output export',
}

// Keeps active background job progress and cancellation accessible from Overview even when
// the tab that started the job (Editor, Output or Training) is currently hidden.
export function ActiveJobsCard({ project }: { project: Project }) {
  const [exportJobs, setExportJobs] = useState<ExportJob[]>([])
  const [runs, setRuns] = useState<Run[]>([])
  const [error, setError] = useState('')

  const poll = useCallback(async () => {
    try {
      const [jobsRes, runsList] = await Promise.all([
        fetch(`/api/exports/jobs?${new URLSearchParams({ project: project.id })}`).then((r) => (r.ok ? r.json() as Promise<ExportJob[]> : [])),
        trainingApi<Run[]>(project.id).catch(() => [] as Run[]),
      ])
      setExportJobs(jobsRes.filter(isExportActive))
      setRuns(runsList.filter(isRunActive))
    } catch {
      // Quietly ignore transient network failures on background polling.
    }
  }, [project.id])

  useEffect(() => {
    void poll()
  }, [poll])

  const hasActive = exportJobs.length > 0 || runs.length > 0
  useEffect(() => {
    if (!hasActive) return
    const timer = setInterval(() => void poll(), 1000)
    return () => clearInterval(timer)
  }, [hasActive, poll])

  if (!hasActive) return null

  async function cancelExport(jobId: string) {
    setError('')
    try {
      const response = await fetch(`/api/exports/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' })
      if (!response.ok) throw new Error('Could not cancel the job.')
      await poll()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not cancel the job.')
    }
  }

  async function cancelRun(runId: string) {
    setError('')
    try {
      await trainingApi(project.id, `/${encodeURIComponent(runId)}/cancel`, { method: 'POST' })
      await poll()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not cancel the training run.')
    }
  }

  return (
    <section aria-label="Active jobs" className="flex flex-col gap-3 rounded-lg border border-accent/60 bg-panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Running jobs</h2>
        <span className="text-xs text-muted">Stays reachable here even if a tab is hidden.</span>
      </div>
      {error && <p role="alert" className="text-sm text-danger-soft">{error}</p>}
      <div className="flex flex-col gap-3">
        {exportJobs.map((job) => (
          <div key={job.id} className="flex flex-col gap-2 rounded-md border border-line bg-field p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-sm font-medium">
                {JOB_LABELS[job.kind]} — {job.state === 'cancelling' ? 'Cancelling…' : job.phase === 'write' ? 'Writing files…' : 'Working…'}
                {job.total > 0 && <span className="ml-2 text-xs font-normal text-muted">({job.done} / {job.total})</span>}
              </p>
              <button
                type="button"
                disabled={job.state === 'cancelling'}
                onClick={() => void cancelExport(job.id)}
                className={`${btnSecondary} px-2.5 py-1 text-xs`}
              >
                Cancel
              </button>
            </div>
            <progress
              aria-label={`${JOB_LABELS[job.kind]} progress`}
              value={job.total ? job.done : undefined}
              max={job.total || undefined}
              className="block h-1.5 w-full accent-accent"
            />
          </div>
        ))}
        {runs.map((run) => (
          <div key={run.id} className="flex flex-col gap-2 rounded-md border border-line bg-field p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p role="status" className="text-sm font-medium">
                Training ({STATE_LABELS[run.state]}): {modelName(run.modelId)} on {run.datasetName}
                <span className="ml-2 text-xs font-normal text-muted">({run.epoch} / {run.epochs} epochs)</span>
              </p>
              <div className="flex items-center gap-2">
                {isTabVisible(project, 'training') && (
                  <Link to={`/project/${project.id}/training`} className="text-xs text-accent-soft hover:underline">
                    Open Training
                  </Link>
                )}
                <button
                  type="button"
                  disabled={run.state === 'cancelling'}
                  onClick={() => void cancelRun(run.id)}
                  className={`${btnSecondary} px-2.5 py-1 text-xs`}
                >
                  Cancel run
                </button>
              </div>
            </div>
            <progress
              aria-label="Training progress"
              value={run.epoch}
              max={run.epochs}
              className="block h-1.5 w-full accent-accent"
            />
          </div>
        ))}
      </div>
    </section>
  )
}

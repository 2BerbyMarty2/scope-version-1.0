import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { bestEpoch, type Run } from '@scope/shared/trainingSchema'
import type { Project } from '@scope/shared/types'
import { isTabVisible } from '@scope/shared/workflowSchema'
import { modelName, when } from '../history/format'
import { trainingApi } from '../training/api'
import { formatMetric, isActive, STATE_LABELS } from '../training/runs'
import { Card, textLink } from './Card'
import { useLoad } from './useLoad'

const RECENT = 3
const COMPARED_EXPORTS = 3
const COMPARED_RUNS = 4

const anyActive = (runs: Run[]) => runs.some(isActive)

// Runs that have a figure, grouped by the export they were measured on. A group of one compares nothing.
function comparisons(runs: Run[]) {
  const groups = new Map<string, { run: Run; value: number }[]>()
  for (const run of runs) {
    const value = bestEpoch(run.metrics)?.map5095
    if (isActive(run) || value === undefined || value === null) continue
    groups.set(run.exportId, [...groups.get(run.exportId) ?? [], { run, value }])
  }
  return [...groups.values()].filter((group) => group.length > 1).slice(0, COMPARED_EXPORTS)
}

// The active job with the recent runs, and the runs that can be compared.
export function RunsCards({ project, version }: { project: Project; version: number }) {
  const projectId = project.id
  const load = useCallback(() => trainingApi<Run[]>(projectId), [projectId])
  const { data, error, retry } = useLoad(load, version, anyActive)
  const history = `/project/${projectId}/history`
  const training = `/project/${projectId}/training`
  const trainingVisible = isTabVisible(project, 'training')
  const historyVisible = isTabVisible(project, 'history')
  const active = data?.find(isActive)
  // Newest first, without the one shown above.
  const recent = data?.filter((run) => run.id !== active?.id).slice(0, RECENT) ?? []
  const groups = data ? comparisons(data) : []

  return (
    <>
      <Card title="Training" loading={!data} error={error} onRetry={retry}>
        {active && (
          <div className="flex min-w-0 flex-col gap-1.5 rounded-md bg-field px-3 py-2">
            <p className="break-words text-sm font-medium">
              {STATE_LABELS[active.state]}: {modelName(active.modelId)} on {active.datasetName}
            </p>
            <progress className="h-1.5 w-full accent-accent" max={active.epochs} value={active.epoch}
              aria-label="Epochs finished" />
            <p className="text-xs text-muted">
              {active.epoch} of {active.epochs} epochs
              {trainingVisible && <> · <Link to={training} className={textLink}>Open the job</Link></>}
            </p>
          </div>
        )}
        {!data?.length ? (
          <p className="text-sm text-muted">
            No training runs yet.{' '}
            {trainingVisible && <Link to={training} className={textLink}>Start one on the Training tab</Link>}
          </p>
        ) : (
          <>
            {!active && <p className="text-sm text-muted">No training job is running.</p>}
            {!!recent.length && (
              <ul aria-label="Recent runs" className="divide-y divide-line">
                {recent.map((run) => {
                  const failed = run.state === 'failed' || run.state === 'interrupted'
                  return (
                    <li key={run.id} className="min-w-0 py-2 first:pt-0 last:pb-0">
                      <p className="break-words text-sm">
                        <span className={failed ? 'font-medium text-danger-soft' : 'font-medium'}>{STATE_LABELS[run.state]}</span>
                        <span className="text-muted"> · {when(run.createdAt)}</span>
                      </p>
                      <p className="break-words text-xs text-muted">{modelName(run.modelId)} · {run.datasetName}</p>
                      {failed && (
                        <>
                          {run.error && <p className="line-clamp-3 break-words text-xs text-danger-soft">{run.error}</p>}
                          {trainingVisible && (
                            <p className="text-xs">
                              <Link to={training} className={textLink}
                                aria-label={`Check the settings and start again, after the run of ${when(run.createdAt)}`}>
                                Check the settings and start again
                              </Link>
                            </p>
                          )}
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
            {historyVisible && <p className="text-sm"><Link to={history} className={textLink}>All runs in History</Link></p>}
          </>
        )}
      </Card>

      {!!groups.length && (
        <Card title="Comparable runs" loading={false} error="" onRetry={retry} className="md:col-span-2">
          <p className="text-xs text-muted">
            Runs are grouped by the dataset export they used. Each figure is from the run’s best epoch.
          </p>
          {groups.map((group) => (
            <div key={group[0].run.exportId} className="flex min-w-0 flex-col gap-1">
              <h4 className="break-words text-sm font-medium">Dataset {group[0].run.datasetName}</h4>
              <ul className="divide-y divide-line rounded-md border border-line">
                {group.slice(0, COMPARED_RUNS).map(({ run, value }) => (
                  <li key={run.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2">
                    <span className="min-w-0 break-words text-xs text-muted">
                      {modelName(run.modelId)} (weights {run.modelRevision}) · {run.datasetName} · {when(run.createdAt)}
                      {run.state !== 'completed' && ` · ${STATE_LABELS[run.state]}`}
                    </span>
                    <span className="text-sm tabular-nums">mAP50-95 {formatMetric(value)}</span>
                  </li>
                ))}
              </ul>
              {historyVisible && (
                <p className="text-sm">
                  <Link to={history} className={textLink} aria-label={`Compare the runs on ${group[0].run.datasetName} in History`}>
                    Compare in History{group.length > COMPARED_RUNS && ` (${group.length} runs)`}
                  </Link>
                </p>
              )}
            </div>
          ))}
        </Card>
      )}
    </>
  )
}

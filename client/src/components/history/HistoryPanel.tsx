import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { models } from '../../data/models'
import type { Run } from '@scope/shared/trainingSchema'
import { useProjectsStore } from '../../store/projects'
import { btnSecondary } from '../../styles'
import type { Project } from '@scope/shared/types'
import { elapsed, formatMetric, isActive, STATE_LABELS } from '../training/runs'
import { useTrainingRuns } from '../training/useTrainingRuns'
import { BEST_METRICS, bestEpoch, canPublish, comparable } from './compare'
import { NewModelNotice } from '../training/NewModelNotice'
import { CompareRuns } from './CompareRuns'
import { modelName, when } from './format'
import { PublishDialog } from './PublishDialog'
import { DeleteRunDialog } from './DeleteRunDialog'
import { ResumeRun } from '../training/ResumeRun'

// The History tab: every run of the project, side by side comparison, and adding results to the library.
export function HistoryPanel({ project }: { project: Project }) {
  return <History key={project.id} project={project} />
}

function History({ project }: { project: Project }) {
  const id = useId()
  const { runs, error, update, reload, forget } = useTrainingRuns(project.id, null)
  const loadProjects = useProjectsStore((s) => s.load)
  const [selection, setSelection] = useState<string[]>([])
  const [publishingId, setPublishingId] = useState<string>()
  const [addedId, setAddedId] = useState<string>()
  const [deletingId, setDeletingId] = useState<string>()
  const heading = useRef<HTMLHeadingElement>(null)
  const [now, setNow] = useState(Date.now)
  const active = !!runs?.some(isActive)

  // Only the clock; the runs are polled by useTrainingRuns.
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  const selected = runs?.filter((run) => selection.includes(run.id)) ?? []
  const toggle = (runId: string) => setSelection((current) =>
    current.includes(runId) ? current.filter((entry) => entry !== runId) : [...current, runId])

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {error && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="break-words text-sm text-danger-soft">{error}</p>
          <button type="button" className={btnSecondary} onClick={reload}>Try again</button>
        </div>
      )}

      <NewModelNotice runs={runs} />

      {selected.length > 1 && <CompareRuns runs={selected} now={now} onClear={() => setSelection([])} />}

      <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
        <h2 id={id} ref={heading} tabIndex={-1} className="text-base font-semibold">Training runs</h2>
        {!runs ? (
          !error && <p role="status" className="text-sm text-muted">Loading runs…</p>
        ) : !runs.length ? (
          <p className="rounded-lg border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
            No training runs yet. <Link to={`/project/${project.id}/training`} className="text-accent-soft underline">Start one on the Training tab</Link>.
          </p>
        ) : (
          <>
            {runs.length > 1 && (
              <p className="text-sm text-muted">
                Select two or more runs to compare them. Only runs that used the same dataset export can be compared,
                because figures measured on different images don’t say which model is better.
              </p>
            )}
            <ul className="flex flex-col gap-3">
              {runs.map((run) => (
                <RunCard key={run.id} run={run} now={now} selectable={runs.length > 1}
                  checked={selection.includes(run.id)} blocked={!comparable(selected, run)} justAdded={addedId === run.id}
                  onToggle={() => toggle(run.id)} onPublish={() => setPublishingId(run.id)} onDelete={() => setDeletingId(run.id)}
                  projectId={project.id} onResumed={update} />
              ))}
            </ul>
          </>
        )}
      </section>

      <DeleteRunDialog
        projectId={project.id}
        run={runs?.find((run) => run.id === deletingId)}
        onClose={() => setDeletingId(undefined)}
        onDeleted={(runId) => {
          setDeletingId(undefined)
          setSelection((current) => current.filter((entry) => entry !== runId))
          forget(runId)
          // The card that had focus is gone; wait for the dialog to close.
          requestAnimationFrame(() => heading.current?.focus())
        }}
      />

      <PublishDialog
        projectId={project.id}
        projectName={project.name}
        run={runs?.find((run) => run.id === publishingId)}
        onClose={() => setPublishingId(undefined)}
        onPublished={(run) => {
          setPublishingId(undefined)
          setAddedId(run.id)
          update(run)
          // The server assigned the model to the project.
          void loadProjects()
        }}
      />
    </div>
  )
}

interface CardProps {
  run: Run
  now: number
  selectable: boolean
  checked: boolean
  // Another dataset export is being compared.
  blocked: boolean
  justAdded: boolean
  onToggle: () => void
  onPublish: () => void
  onDelete: () => void
  projectId: string
  onResumed: (run: Run) => void
}

function RunCard({ run, now, selectable, checked, blocked, justAdded, onToggle, onPublish, onDelete, projectId, onResumed }: CardProps) {
  const id = useId()
  const best = bestEpoch(run.metrics)
  const link = useRef<HTMLAnchorElement>(null)
  // A page open since before the model was added doesn't have it yet.
  const inLibrary = models.some((model) => model.id === run.publishedAs)

  // The button that had focus is gone once the model is added.
  useEffect(() => {
    if (justAdded) link.current?.focus()
  }, [justAdded])

  const facts = [
    { term: 'Duration', value: elapsed(run, now) },
    { term: 'Dataset export', value: run.datasetName },
    { term: 'Base model', value: modelName(run.modelId) },
    { term: 'Epochs done', value: `${run.epoch} of ${run.epochs}` },
    ...BEST_METRICS.map(({ key, label }) => ({ term: label, value: formatMetric(best?.[key]) })),
  ]

  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-lg border border-line bg-panel p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={`${id}-title`} className="text-sm font-semibold">
          {when(run.createdAt)} <span className="font-normal text-muted">· {STATE_LABELS[run.state]}{run.startedBy === 'agent' && ' · Started by an agent'}</span>
        </h3>
        {selectable && (
          <label className={`flex items-center gap-2 text-sm ${blocked ? 'text-faint' : 'cursor-pointer'}`}>
            <input type="checkbox" checked={checked} disabled={blocked} onChange={onToggle}
              aria-describedby={blocked ? `${id}-blocked ${id}-title` : `${id}-title`} className="size-4 accent-accent" />
            Compare
          </label>
        )}
      </div>
      {blocked && (
        <p id={`${id}-blocked`} className="text-xs text-faint">Uses a different dataset export than the selected runs.</p>
      )}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {facts.map(({ term, value }) => (
          <div key={term} className="min-w-0 rounded-md bg-field px-3 py-2">
            <dt className="text-xs text-muted">{term}</dt>
            <dd className="break-words text-sm font-medium tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      {best && <p className="text-xs text-muted">Metrics are from epoch {best.epoch}, the one with the highest mAP50-95.</p>}

      {run.error && <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm text-danger-soft">{run.error}</p>}

      {run.resumable && <ResumeRun projectId={projectId} run={run} onResumed={onResumed} />}
      {(canPublish(run) || !isActive(run)) && (
        <div className="flex flex-wrap gap-3">
          {canPublish(run) && (
            <button type="button" className={btnSecondary} aria-describedby={`${id}-title`} onClick={onPublish}>
              Add to model library
            </button>
          )}
          {!isActive(run) && (
            <button type="button" className={btnSecondary} aria-describedby={`${id}-title`} onClick={onDelete}>
              Delete
            </button>
          )}
        </div>
      )}
      {run.publishedAs && (
        <p className="break-words text-sm text-muted">
          In the model library as{' '}
          {inLibrary
            ? <Link ref={link} to={`/models/${run.publishedAs}`} className="text-accent-soft underline">{modelName(run.publishedAs)}</Link>
            : <>{run.publishedAs}. Reload the page to see it.</>}
        </p>
      )}
    </li>
  )
}

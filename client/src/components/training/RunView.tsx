import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { models } from '../../data/models'
import type { EpochMetrics, Run, RunDetail, RunState } from '@scope/shared/trainingSchema'
import { btnDanger, btnSecondary } from '../../styles'
import { Dialog } from '../ui/Dialog'
import { trainingApi } from './api'
import { ResumeRun } from './ResumeRun'
import { DEVICE_LABELS, elapsed, formatMetric, isActive, STATE_LABELS } from './runs'

const METRICS: { key: Exclude<keyof EpochMetrics, 'epoch'>; label: string }[] = [
  { key: 'boxLoss', label: 'Box loss' },
  { key: 'clsLoss', label: 'Class loss' },
  { key: 'dflLoss', label: 'DFL loss' },
  { key: 'precision', label: 'Precision' },
  { key: 'recall', label: 'Recall' },
  { key: 'map50', label: 'mAP50' },
  { key: 'map5095', label: 'mAP50-95' },
]

const DOTS: Record<RunState, string> = {
  queued: 'bg-faint', running: 'bg-accent', cancelling: 'bg-warn', cancelled: 'bg-faint',
  failed: 'bg-danger', interrupted: 'bg-warn', completed: 'bg-accent',
}

const modelName = (id: string) => models.find((model) => model.id === id)?.name ?? id
const when = (date: string) => new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })

function StateLabel({ state }: { state: RunState }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${DOTS[state]}`} />
      {STATE_LABELS[state]}
    </span>
  )
}

export function RunView({ projectId, run, onChange }: { projectId: string; run: Run | RunDetail; onChange: (run: Run) => void }) {
  const [confirming, setConfirming] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState('')
  const [now, setNow] = useState(Date.now)
  const active = isActive(run)
  const state: RunState = active && cancelling ? 'cancelling' : run.state
  const latest = run.metrics.at(-1)
  const [stuck, setStuck] = useState(false)

  // A worker that hasn't stopped after a while can be killed: the server does that on a second cancel.
  useEffect(() => {
    setStuck(false)
    if (state !== 'cancelling') return
    const timer = window.setTimeout(() => setStuck(true), 12_000)
    return () => window.clearTimeout(timer)
  }, [state, run.id])

  // Only the clock; the run itself is polled by useTrainingRuns.
  useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])

  async function cancel() {
    setConfirming(false)
    setCancelling(true)
    setCancelError('')
    try {
      onChange(await trainingApi<Run>(projectId, `/${encodeURIComponent(run.id)}/cancel`, { method: 'POST' }))
    } catch (failure) {
      setCancelling(false)
      setCancelError(failure instanceof Error ? failure.message : 'The run could not be cancelled.')
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-4 rounded-lg border border-line bg-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p role="status" className="text-sm font-semibold"><StateLabel state={state} /></p>
          <p className="break-words text-xs text-muted">
            {run.datasetName} · {modelName(run.modelId)} · Image size {run.imageSize} · Batch {run.batch} · Seed {run.seed} · {when(run.createdAt)}{run.startedBy === 'agent' && ' · Started by an agent'}
          </p>
        </div>
        {active && (
          <button type="button" className={btnSecondary} disabled={state === 'cancelling' && !stuck}
            onClick={() => state === 'cancelling' ? void cancel() : setConfirming(true)}>
            {state !== 'cancelling' ? 'Cancel run' : stuck ? 'Force stop' : 'Cancelling…'}
          </button>
        )}
      </div>

      {run.error && <p role="alert" className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words text-sm text-danger-soft">{run.error}</p>}
      {!run.error && run.state === 'interrupted' && <p className="text-sm text-warn">The run stopped without finishing.</p>}
      {cancelError && <p role="alert" className="break-words text-sm text-danger-soft">{cancelError}</p>}
      {run.resumable && <ResumeRun projectId={projectId} run={run} onResumed={(next) => { setCancelling(false); onChange(next) }} />}

      <div className="flex flex-col gap-1">
        <p className="text-sm">Epoch {run.epoch} of {run.epochs}</p>
        <progress aria-label="Epochs finished" max={run.epochs} value={run.state === 'queued' ? undefined : run.epoch}
          className="block h-1.5 w-full accent-accent" />
      </div>

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Fact term="Device" value={run.device ? DEVICE_LABELS[run.device] : active ? 'Not picked yet' : '—'} />
        <Fact term="Elapsed" value={elapsed(run, now)} />
        {METRICS.map(({ key, label }) => <Fact key={key} term={label} value={formatMetric(latest?.[key])} />)}
      </dl>

      {run.best && !active && (
        <p className="break-all text-sm text-muted">Best weights, in this run’s folder: <span className="font-mono text-xs">{run.best}</span></p>
      )}

      {run.metrics.length > 0 && (
        <div tabIndex={0} role="region" aria-label="Metrics by epoch"
          className="max-h-64 overflow-auto rounded-md border border-line focus-visible:outline-2 focus-visible:outline-accent-soft">
          <table className="w-full whitespace-nowrap text-right text-xs">
            <thead className="sticky top-0 bg-field text-muted">
              <tr>
                <th scope="col" className="px-2 py-1.5 font-medium">Epoch</th>
                {METRICS.map(({ key, label }) => <th key={key} scope="col" className="px-2 py-1.5 font-medium">{label}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {run.metrics.map((entry) => (
                <tr key={entry.epoch}>
                  <th scope="row" className="px-2 py-1 font-normal text-muted">{entry.epoch}</th>
                  {METRICS.map(({ key }) => <td key={key} className="px-2 py-1 tabular-nums">{formatMetric(entry[key])}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {'log' in run && <Log text={run.log} />}

      <Dialog open={confirming && active} onClose={() => setConfirming(false)} title="Cancel this training run?">
        <p className="mt-2 text-sm text-muted">Training stops. You can resume it later from its last finished epoch.</p>
        <div className="mt-6 flex justify-end gap-3">
          <button type="button" className={btnSecondary} onClick={() => setConfirming(false)}>Keep running</button>
          <button type="button" className={btnDanger} onClick={() => void cancel()}>Cancel run</button>
        </div>
      </Dialog>
    </div>
  )
}

function Fact({ term, value }: { term: string; value: string }) {
  return (
    <div className="min-w-0 rounded-md bg-field px-3 py-2">
      <dt className="text-xs text-muted">{term}</dt>
      <dd className="break-words text-sm font-medium tabular-nums">{value}</dd>
    </div>
  )
}

// Stays at the end while new lines arrive, unless the reader has scrolled up.
function Log({ text }: { text: string }) {
  const box = useRef<HTMLPreElement>(null)
  const follow = useRef(true)
  const [open, setOpen] = useState(false)

  useLayoutEffect(() => {
    if (open && follow.current && box.current) box.current.scrollTop = box.current.scrollHeight
  }, [text, open])

  return (
    <details onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer rounded text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent-soft">Log</summary>
      <pre ref={box} tabIndex={0} role="group" aria-label="Training log"
        onScroll={(e) => {
          const el = e.currentTarget
          follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24
        }}
        className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md border border-line bg-field p-3 font-mono text-xs text-muted focus-visible:outline-2 focus-visible:outline-accent-soft">
        {text || 'No output yet.'}
      </pre>
    </details>
  )
}

export function RunList({ runs, shownId, onSelect }: { runs: Run[]; shownId: string | undefined; onSelect: (id: string) => void }) {
  return (
    <ul aria-label="All runs of this project" className="max-h-52 divide-y divide-line overflow-y-auto rounded-lg border border-line bg-panel">
      {runs.map((run) => (
        <li key={run.id}>
          <button type="button" aria-current={run.id === shownId ? 'true' : undefined} onClick={() => onSelect(run.id)}
            className="flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors hover:bg-white/5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent-soft aria-[current]:bg-field">
            <span className="min-w-0 break-words">{when(run.createdAt)} · {run.datasetName} · {modelName(run.modelId)}{run.startedBy === 'agent' && ' · Started by an agent'}</span>
            <span className="text-muted"><StateLabel state={run.state} /></span>
          </button>
        </li>
      ))}
    </ul>
  )
}

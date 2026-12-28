import { useId } from 'react'
import type { Run } from '@scope/shared/trainingSchema'
import { btnSecondary } from '../../styles'
import { DEVICE_CHOICES, DEVICE_LABELS, elapsed, formatMetric, STATE_LABELS } from '../training/runs'
import { BEST_METRICS, bestEpoch, differs } from './compare'
import { modelName, when } from './format'

interface Row {
  label: string
  value: (run: Run) => string
}

const SETTINGS: Row[] = [
  { label: 'Base model', value: (run) => modelName(run.modelId) },
  { label: 'Base weights', value: (run) => run.modelRevision },
  { label: 'Epochs asked for', value: (run) => String(run.epochs) },
  { label: 'Image size', value: (run) => String(run.imageSize) },
  { label: 'Batch', value: (run) => String(run.batch) },
  { label: 'Device asked for', value: (run) => DEVICE_CHOICES[run.requestedDevice] },
  { label: 'Device used', value: (run) => run.device ? DEVICE_LABELS[run.device] : '—' },
  { label: 'Seed', value: (run) => String(run.seed) },
]

// Selected runs side by side. All of them used the same dataset export.
export function CompareRuns({ runs, now, onClear }: { runs: Run[]; now: number; onClear: () => void }) {
  const id = useId()
  const results: Row[] = [
    { label: 'State', value: (run) => STATE_LABELS[run.state] },
    { label: 'Duration', value: (run) => elapsed(run, now) },
    { label: 'Epochs done', value: (run) => String(run.epoch) },
    { label: 'Best epoch', value: (run) => String(bestEpoch(run.metrics)?.epoch ?? '—') },
    ...BEST_METRICS.map(({ key, label }) => ({ label, value: (run: Run) => formatMetric(bestEpoch(run.metrics)?.[key]) })),
  ]

  const group = (title: string, rows: Row[], mark: boolean) => (
    <tbody className="divide-y divide-line border-t border-line">
      <tr className="bg-field">
        <th scope="colgroup" colSpan={runs.length + 1} className="px-3 py-1.5 text-left font-medium text-muted">{title}</th>
      </tr>
      {rows.map(({ label, value }) => {
        const values = runs.map(value)
        const different = mark && differs(values)
        return (
          <tr key={label} className={different ? 'bg-accent/10' : undefined}>
            <th scope="row" className="px-3 py-1.5 text-left font-normal text-muted">
              {label}
              {different && <span className="ml-2 text-accent-soft">Differs</span>}
            </th>
            {values.map((entry, index) => <td key={runs[index].id} className="px-3 py-1.5 tabular-nums">{entry}</td>)}
          </tr>
        )
      })}
    </tbody>
  )

  return (
    <section aria-labelledby={id} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={id} className="text-base font-semibold">Comparison</h2>
        <button type="button" className={btnSecondary} onClick={onClear}>Clear selection</button>
      </div>
      <p className="break-words text-sm text-muted">
        All {runs.length} runs used the dataset export {runs[0].datasetName}. Figures are from each run’s best epoch.
      </p>
      <div tabIndex={0} role="region" aria-labelledby={id}
        className="overflow-x-auto rounded-lg border border-line bg-panel focus-visible:outline-2 focus-visible:outline-accent-soft">
        <table className="w-full whitespace-nowrap text-left text-xs">
          <thead className="text-muted">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">Run</th>
              {runs.map((run) => <th key={run.id} scope="col" className="px-3 py-2 font-medium">{when(run.createdAt)}</th>)}
            </tr>
          </thead>
          {group('Settings', SETTINGS, true)}
          {group('Results', results, false)}
        </table>
      </div>
    </section>
  )
}

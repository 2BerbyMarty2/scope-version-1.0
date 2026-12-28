import { Link } from 'react-router-dom'
import { models } from '../../data/models'
import type { Model } from '@scope/shared/types'

// These pairs measure the same thing (COCO average precision over IoU .5:.95),
// so they are compared together even though the two sources name them differently.
const SAME_METRIC: Record<string, string> = {
  'Box AP (COCO)': 'mAP50-95 (COCO)',
  'Mask AP (COCO)': 'Mask mAP50-95 (COCO)',
}
const metricKey = (label: string) => SAME_METRIC[label] ?? label

const MAX_BARS = 8

// The model's accuracy figure, with bars against other models of the same type
// that report the same metric, then its other figures and where they come from.
export function Performance({ model }: { model: Model }) {
  const metric = model.details.metric
  const value = metric ? Number(metric.value) : NaN
  const hasMetric = !!metric && Number.isFinite(value)
  const benchmarks = model.benchmarks ?? []

  return (
    <div className="flex flex-col gap-5">
      {hasMetric ? <Comparison model={model} label={metric.label} value={metric.value} /> : (
        <p className="text-sm text-muted">
          {model.kind === 'trained'
            ? 'Not measured yet. Your own accuracy figures will appear here once this model has been evaluated.'
            : 'No accuracy figure for this model yet.'}
        </p>
      )}

      {benchmarks.length > 0 && (
        <div>
          <h3 className="mb-2 text-xs text-faint">More figures</h3>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {benchmarks.map((b) => (
              <div key={b.label} className="min-w-0">
                <dt className="text-xs text-faint">{b.label}</dt>
                <dd className="text-sm">{b.value}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {model.figuresFrom && <p className="text-xs text-faint">Where these figures come from: {model.figuresFrom}</p>}
    </div>
  )
}

function Comparison({ model, label, value }: { model: Model; label: string; value: string }) {
  const key = metricKey(label)
  const peers = models
    .flatMap((m) => {
      const v = m.details.metric ? Number(m.details.metric.value) : NaN
      return m.type === model.type && m.details.metric && metricKey(m.details.metric.label) === key && Number.isFinite(v)
        ? [{ model: m, value: v, shown: m.details.metric.value }]
        : []
    })
    .sort((a, b) => b.value - a.value)

  // Show the top ones, and always include this model.
  const rows = peers.slice(0, MAX_BARS)
  if (!rows.some((r) => r.model.id === model.id)) {
    rows.splice(MAX_BARS - 1, 1, peers.find((r) => r.model.id === model.id)!)
  }
  const max = Math.max(...rows.map((r) => r.value))

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="text-3xl font-semibold tracking-tight">{value}</p>
        <p className="text-sm text-muted">{label}</p>
      </div>

      {rows.length > 1 && (
        <div>
          <h3 className="mb-2 text-xs text-faint">
            Compared with other {model.type === 'detection' ? 'object detection' : model.type} models
          </h3>
          <ul className="flex flex-col gap-2">
            {rows.map(({ model: m, value: v, shown }) => {
              const current = m.id === model.id
              return (
                <li
                  key={m.id}
                  className="grid grid-cols-[minmax(0,10rem)_1fr_3rem] items-center gap-3 text-sm sm:grid-cols-[minmax(0,14rem)_1fr_3rem]"
                >
                  {current ? (
                    <span aria-current="true" className="truncate font-semibold" title={m.name}>
                      {m.name}
                    </span>
                  ) : (
                    <Link to={`/models/${m.id}`} className="truncate text-muted hover:text-fg" title={m.name}>
                      {m.name}
                    </Link>
                  )}
                  <span aria-hidden="true" className="h-1.5 overflow-hidden rounded-full bg-field">
                    <span
                      className={`block h-full rounded-full ${current ? 'bg-accent-soft' : 'bg-line-hover'}`}
                      style={{ width: `${(v / max) * 100}%` }}
                    />
                  </span>
                  <span className={`text-right tabular-nums ${current ? 'font-semibold' : 'text-muted'}`}>{shown}</span>
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-xs text-faint">
            Each model's own published figure, so treat it as a rough guide rather than a like-for-like test.
          </p>
        </div>
      )}
    </div>
  )
}

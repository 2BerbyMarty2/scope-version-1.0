import { MODEL_TYPE_LABELS, type ModelType } from '@scope/shared/types'

export function ModelTypeBadge({ type }: { type: ModelType }) {
  return (
    <span className="shrink-0 rounded border border-line bg-field px-1.5 py-px text-xs text-muted">
      {MODEL_TYPE_LABELS[type]}
    </span>
  )
}

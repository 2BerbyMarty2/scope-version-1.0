import { MODEL_TYPE_LABELS, type ModelType } from '@scope/shared/types'
import { ChipFilter } from '../ui/ChipFilter'

export type ModelFilterValue = 'all' | ModelType

const OPTIONS: { value: ModelFilterValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'detection', label: MODEL_TYPE_LABELS.detection },
  { value: 'segmentation', label: MODEL_TYPE_LABELS.segmentation },
  { value: 'classification', label: MODEL_TYPE_LABELS.classification },
]

interface ModelFilterProps {
  value: ModelFilterValue
  onChange: (value: ModelFilterValue) => void
  counts: Record<ModelFilterValue, number>
}

export function ModelFilter({ value, onChange, counts }: ModelFilterProps) {
  return <ChipFilter label="Filter by model type" options={OPTIONS} value={value} onChange={onChange} counts={counts} />
}

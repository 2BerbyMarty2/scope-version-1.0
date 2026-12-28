import type { ModelKind } from '@scope/shared/types'
import { ChipFilter } from '../ui/ChipFilter'

export type KindFilterValue = 'all' | ModelKind

const OPTIONS: { value: KindFilterValue; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'trained', label: 'Trained' },
  { value: 'standard', label: 'Standard' },
]

interface KindFilterProps {
  value: KindFilterValue
  onChange: (value: KindFilterValue) => void
  counts: Record<KindFilterValue, number>
}

export function KindFilter({ value, onChange, counts }: KindFilterProps) {
  return <ChipFilter label="Filter by kind" options={OPTIONS} value={value} onChange={onChange} counts={counts} />
}

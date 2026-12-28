import type { DatasetSplit } from '@scope/shared/datasetSchema'

export const SPLITS: { id: DatasetSplit; label: string }[] = [
  { id: 'train', label: 'Training' },
  { id: 'val', label: 'Validation' },
  { id: 'test', label: 'Test' },
]

export const count = (value: number, one: string, many = one + 's') => `${value} ${value === 1 ? one : many}`

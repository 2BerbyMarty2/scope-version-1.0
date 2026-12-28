// Pure helpers for the History tab, so node --test can load this file.
import { bestEpoch, type Run } from '@scope/shared/trainingSchema'

// Figures are only comparable when they were measured on the same export. A new export can take an old
// one's name, so this goes by id.
export const comparable = (selected: readonly Pick<Run, 'exportId'>[], run: Pick<Run, 'exportId'>) =>
  !selected.length || selected[0].exportId === run.exportId

export const canPublish = (run: Pick<Run, 'state' | 'best' | 'publishedAs'>) =>
  run.state === 'completed' && !!run.best && !run.publishedAs

export const differs = (values: readonly string[]) => new Set(values).size > 1

export const BEST_METRICS = [
  { key: 'map50', label: 'mAP50' },
  { key: 'map5095', label: 'mAP50-95' },
  { key: 'precision', label: 'Precision' },
  { key: 'recall', label: 'Recall' },
] as const

export { bestEpoch }

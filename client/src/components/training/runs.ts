// Pure helpers for the Training tab. Type imports only, so node --test can load this file.
import type { Run, RunState } from '@scope/shared/trainingSchema'
import type { SavedExport } from '@scope/shared/datasetSchema'

export const STATE_LABELS: Record<RunState, string> = {
  queued: 'Waiting to start',
  running: 'Running',
  cancelling: 'Cancelling…',
  cancelled: 'Cancelled',
  failed: 'Failed',
  interrupted: 'Interrupted',
  completed: 'Completed',
}

export const isActive = (run: Pick<Run, 'state'>) =>
  run.state === 'queued' || run.state === 'running' || run.state === 'cancelling'

export const DEVICE_LABELS = { cpu: 'CPU', mps: 'Apple GPU', cuda: 'NVIDIA GPU' }
export const DEVICE_CHOICES = { auto: 'Auto', cpu: 'CPU', gpu: 'GPU' }

// Only a dataset that is still on disk and has images to train on and to check against.
export const trainable = (entry: Pick<SavedExport, 'present' | 'counts' | 'format'>) =>
  (entry.format ?? 'yolo-detect') === 'yolo-detect' && entry.present && !!entry.counts.train?.images && !!entry.counts.val?.images

export const NUMBER_FIELDS = {
  epochs: { label: 'Epochs', hint: 'A whole number from 1 to 1000.' },
  imageSize: { label: 'Image size', hint: 'A multiple of 32 from 64 to 2048.' },
  batch: { label: 'Batch', hint: 'A whole number from 1 to 256.' },
  seed: { label: 'Seed', hint: 'A whole number from 0 to 2147483647.' },
}

export type NumberFieldName = keyof typeof NUMBER_FIELDS

// An empty box is not zero.
export const toNumber = (text: string) => (text.trim() === '' ? Number.NaN : Number(text))

// One message for each field the schema rejected.
export function fieldErrors(issues: readonly { path: readonly PropertyKey[]; message: string }[]) {
  const errors: Record<string, string> = {}
  for (const { path, message } of issues) {
    const field = String(path[0] ?? 'form')
    errors[field] ??= field in NUMBER_FIELDS ? NUMBER_FIELDS[field as NumberFieldName].hint : message
  }
  return errors
}

export const formatMetric = (value: number | null | undefined) =>
  value === null || value === undefined || !Number.isFinite(value) ? '—' : value.toFixed(3)

export function formatDuration(ms: number) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const seconds = Math.floor(ms / 1000)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (hours) return `${hours} h ${minutes} min`
  return minutes ? `${minutes} min ${seconds % 60} s` : `${seconds} s`
}

// A run that stopped without saying when has no known length.
export function elapsed(run: Pick<Run, 'state' | 'startedAt' | 'finishedAt'>, now: number) {
  if (!run.startedAt) return '—'
  const end = isActive(run) ? now : run.finishedAt ? Date.parse(run.finishedAt) : Number.NaN
  return formatDuration(Math.max(0, end - Date.parse(run.startedAt)))
}

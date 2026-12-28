import { z } from 'zod'

// What the Training tab asks for. Folders and weights are found on the server from the ids.
export const trainingRequest = z.object({
  exportId: z.string().max(80),
  modelId: z.string().max(80).regex(/^[a-z0-9][a-z0-9._-]*$/i),
  epochs: z.number().int().min(1).max(1000),
  imageSize: z.number().int().min(64).max(2048).multipleOf(32),
  batch: z.number().int().min(1).max(256),
  device: z.enum(['auto', 'cpu', 'gpu']),
  seed: z.number().int().min(0).max(2 ** 31 - 1),
}).strict()

export type TrainingRequest = z.infer<typeof trainingRequest>

// Adding a finished run's weights to the model library. The name also gives the model its id.
export const publishRequest = z.object({ name: z.string().trim().min(1).max(60) }).strict()

// What the database keeps about a run. It never changes; progress is in the run's own folder.
export const runRecordSchema = trainingRequest.extend({
  id: z.string(),
  createdAt: z.string(),
  datasetName: z.string(),
  // The first 12 characters of the base weights file's SHA-256.
  modelRevision: z.string(),
})

export type RunRecord = z.infer<typeof runRecordSchema>

const metric = z.number().nullable()

export const epochMetricsSchema = z.object({
  epoch: z.number().int().positive(),
  boxLoss: metric, clsLoss: metric, dflLoss: metric,
  precision: metric, recall: metric, map50: metric, map5095: metric,
})

export type EpochMetrics = z.infer<typeof epochMetricsSchema>

// The epoch with the highest mAP50-95, or nothing when no epoch reported one.
export function bestEpoch(metrics: readonly EpochMetrics[]): EpochMetrics | undefined {
  let best: EpochMetrics | undefined
  for (const entry of metrics) {
    if (entry.map5095 !== null && (!best || entry.map5095 >= best.map5095!)) best = entry
  }
  return best
}

// status.json, written by the Python worker.
export const workerStatusSchema = z.object({
  state: z.enum(['running', 'completed', 'failed', 'cancelled']),
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  updatedAt: z.string(),
  // Epochs finished.
  epoch: z.number().int().nonnegative(),
  // Null until the run has picked one.
  device: z.enum(['cpu', 'mps', 'cuda']).nullable(),
  metrics: z.array(epochMetricsSchema),
  error: z.string().nullable(),
  versions: z.record(z.string(), z.string()),
  // Relative to the run folder. Null when there are no usable weights.
  best: z.string().nullable(),
})

export type WorkerStatus = z.infer<typeof workerStatusSchema>

export const runState = z.enum(['queued', 'running', 'cancelling', 'cancelled', 'failed', 'interrupted', 'completed'])
export type RunState = z.infer<typeof runState>

export interface Run extends Omit<RunRecord, 'device'>, Omit<WorkerStatus, 'state' | 'startedAt' | 'updatedAt'> {
  // What was asked for; `device` is what the worker picked.
  requestedDevice: TrainingRequest['device']
  state: RunState
  startedAt: string | null
  // The id of the models/ folder made from this run, if there is one.
  publishedAs: string | null
}

export interface RunDetail extends Run {
  // The end of the worker's output.
  log: string
}

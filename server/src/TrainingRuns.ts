import { spawn } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import {
  chmodSync, closeSync, constants, copyFileSync, existsSync, fstatSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync,
  realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { copyFile, mkdir, rm } from 'node:fs/promises'
import path from 'node:path'
import {
  bestEpoch, publishRequest, trainingRequest, workerStatusSchema,
  type Run, type RunDetail, type RunRecord, type RunStarter, type RunState, type WorkerStatus,
} from '@scope/shared/trainingSchema'
import { findWeights, modelType } from './ModelInference.ts'
import { pythonCandidates } from './process.ts'
import { ImageRequestError } from './ProjectImages.ts'
import type { ProjectRepository } from './ProjectRepository.ts'
import type { SavedExport } from '@scope/shared/datasetSchema'

// Starts and follows training runs. Each run is a folder in `runsDir` that the Python worker
// (`python -m vision.train_worker <folder>`) reports into, so a run goes on when the server stops.
// The database only keeps what was asked for; how a run is doing is always read from its folder.

// Returns the pid, or nothing when the program couldn't be started.
export type SpawnWorker = (python: string, args: string[], cwd: string, logFile: string) => number | undefined

// How long a worker may take to write its first status, and how old a status may be before the run is given up.
const STARTING_MS = 5 * 60_000
const SILENT_MS = 10 * 60_000
// How long a cancelled worker gets to stop by itself before a second cancel kills it.
const KILL_AFTER_MS = 10_000
const LOG_BYTES = 256 * 1024
export const LOG_CHARACTERS = 16 * 1024

// Run folders being started right now, so two requests can't both find nothing running.
const starting = new Set<string>()

const spawnDetached: SpawnWorker = (python, args, cwd, logFile) => {
  const log = openSync(logFile, 'a')
  try {
    const child = spawn(python, args, {
      cwd, detached: true, windowsHide: true, stdio: ['ignore', log, log],
      env: { ...process.env, PYTHONUNBUFFERED: '1' },
    })
    // Without a listener a missing program would crash the server. The missing pid says it failed.
    child.on('error', () => {})
    child.unref()
    return child.pid
  } finally {
    closeSync(log)
  }
}

// Why a dataset can't be trained on, if it can't.
export function datasetProblem(dataset: SavedExport): { status: number; message: string } | undefined {
  if (!dataset.present) return { status: 409, message: 'This dataset is no longer where it was saved. Export it again.' }
  if (!dataset.counts.train?.images || !dataset.counts.val?.images) {
    return { status: 422, message: 'Training needs images to learn from and images to check against. Export the dataset again with a training and a validation share.' }
  }
}

// The weights a run would start from. Throws why the model can't be trained.
export async function trainableWeights(root: string, modelId: string): Promise<string> {
  const weights = await findWeights(path.join(root, 'models'), modelId)
  const type = await modelType(root, modelId)
  if (type !== 'detection') {
    throw new ImageRequestError(422, type === undefined
      ? 'The details of this model could not be read.'
      : 'Only object detection models can be trained so far.')
  }
  return weights
}

export function trainingRuns(projectRoot: string, runsDir: string, repository: () => ProjectRepository, spawnWorker: SpawnWorker = spawnDetached) {
  const root = path.resolve(projectRoot)
  const runs = path.resolve(runsDir)

  const modelsDir = path.join(root, 'models')

  // Which run each model folder was made from, by the `runId` in its model.json.
  const published = (): Map<string, string> => new Map(entries(modelsDir)
    .filter((name) => !name.startsWith('.'))
    .flatMap((name): [string, string][] => {
      const runId = readJsonFile(path.join(modelsDir, name, 'model.json'))?.runId
      return typeof runId === 'string' ? [[runId, name]] : []
    }))

  const view = (record: RunRecord, models = published()): Run => {
    const { state, status, error } = inspect(path.join(runs, record.id))
    return {
      ...record,
      startedBy: record.startedBy ?? 'app',
      state,
      startedAt: status?.startedAt ?? null,
      finishedAt: status?.finishedAt ?? null,
      epoch: status?.epoch ?? 0,
      // The record's `device` is what was asked for. A run's is what the worker picked.
      requestedDevice: record.device,
      device: status?.device ?? null,
      metrics: status?.metrics ?? [],
      error,
      versions: status?.versions ?? {},
      best: status?.best ?? null,
      publishedAs: models.get(record.id) ?? null,
    }
  }

  const find = (projectId: string, id: string): RunRecord => {
    const record = repository().runs(projectId).find((run) => run.id === id)
    if (!record) throw new ImageRequestError(404, 'This training run is not in the project.')
    return record
  }

  // Looks at the folders, not one project's rows: there is one computer to train on.
  const anyActive = () => entries(runs).some((name) => {
    const folder = path.join(runs, name)
    return existsSync(path.join(folder, 'config.json')) && isActive(inspect(folder).state)
  })

  // Spawns the worker with the first Python that starts: the project's own one if it is there.
  const launch = (folder: string): number => {
    const [venv, ...system] = pythonCandidates(root, process.platform)
    for (const python of existsSync(venv.file) ? [venv] : system) {
      try {
        const pid = spawnWorker(python.file, [...python.args, '-m', 'vision.train_worker', folder], root, path.join(folder, 'log.txt'))
        if (pid !== undefined) return pid
      } catch {
        // Try the next one.
      }
    }
    throw new ImageRequestError(503, 'Python could not be started, so training did not begin. Check the project\'s .venv.')
  }

  return {
    list(projectId: string): Run[] {
      const models = published()
      return repository().runs(projectId).map((record) => view(record, models))
    },

    get(projectId: string, id: string): RunDetail {
      const record = find(projectId, id)
      return { ...view(record), log: readLog(path.join(runs, record.id, 'log.txt')) }
    },

    async start(projectId: string, input: unknown, startedBy: RunStarter = 'app'): Promise<Run> {
      const parsed = trainingRequest.safeParse(input)
      if (!parsed.success) throw new ImageRequestError(400, 'Check the training settings.')
      const request = parsed.data

      const dataset = repository().exports(projectId).find((entry) => entry.id === request.exportId)
      if (!dataset) throw new ImageRequestError(404, 'This export is not in the project.')
      const problem = datasetProblem(dataset)
      if (problem) throw new ImageRequestError(problem.status, problem.message)

      if (starting.has(runs)) throw new ImageRequestError(409, 'Another training run is being started.')
      starting.add(runs)
      try {
        const weights = await trainableWeights(root, request.modelId)
        if (anyActive()) {
          throw new ImageRequestError(409, 'Another training run is still going. Wait for it to finish or cancel it.')
        }

        const id = randomUUID()
        const folder = path.join(runs, id)
        let pid: number | undefined
        try {
          await mkdir(folder, { recursive: true, mode: 0o700 })
          // A copy, so the run keeps the weights it started from whatever happens to the model.
          const base = path.join(folder, 'base.pt')
          await copyFile(weights, base)
          const { epochs, imageSize, batch, device, seed } = request
          writeFileSync(path.join(folder, 'config.json'), JSON.stringify(
            { dataset: dataset.path, weights: base, epochs, imageSize, batch, device, seed }, null, 2))
          const record: RunRecord = {
            ...request, startedBy, id, createdAt: new Date().toISOString(), datasetName: dataset.name,
            modelRevision: createHash('sha256').update(readFileSync(base)).digest('hex').slice(0, 12),
          }
          pid = launch(folder)
          writeFileSync(path.join(folder, 'pid'), String(pid))
          repository().recordRun(projectId, record)
          return view(record)
        } catch (error) {
          if (pid !== undefined) kill(pid)
          await rm(folder, { recursive: true, force: true })
          if (error instanceof ImageRequestError) throw error
          throw new ImageRequestError(500, 'The training run could not be set up.')
        }
      } finally {
        starting.delete(runs)
      }
    },

    // Adds a completed run's best weights to models/ and assigns the new model to the project.
    // All of it is synchronous: nothing else runs in between, so two requests can't take the same
    // name, and the dev server sees the models folder change only after the work is done.
    publish(projectId: string, id: string, input: unknown): Run {
      const parsed = publishRequest.safeParse(input)
      if (!parsed.success) throw new ImageRequestError(400, 'Give the model a name of up to 60 characters.')
      const { name } = parsed.data
      const record = find(projectId, id)
      const folder = path.join(runs, record.id)

      const existing = published().get(record.id)
      if (existing) throw new ImageRequestError(409, `This run is already in the model library, as "${existing}".`)
      const { state, status } = inspect(folder)
      if (state !== 'completed') throw new ImageRequestError(409, 'Only a completed run can be added to the model library.')
      const weights = status?.best ? fileInside(folder, status.best) : undefined
      if (!weights) throw new ImageRequestError(409, 'The best weights of this run are missing.')

      const modelId = slug(name)
      if (!modelId) throw new ImageRequestError(400, 'Use at least one English letter (a to z) or number in the name.')
      // "downloads" and "import" are routes under /api/models.
      const reserved = ['downloads', 'import', ...repository().usedModelIds().map((id) => id.toLowerCase())]
      if (takenIds(root).has(modelId) || reserved.includes(modelId)) {
        throw new ImageRequestError(409, `A model with the id "${modelId}" already exists. Choose another name.`)
      }
      const base = baseModel(root, record.modelId)
      if (!base) {
        throw new ImageRequestError(409, 'The model this run was trained from is no longer available, so the new model can\'t be described.')
      }
      const manifest = readDataset(path.join(folder, 'manifest.json'))
      if (!manifest) throw new ImageRequestError(409, 'The list of this run\'s dataset images and classes can\'t be read.')

      // Hidden, so the app's scan skips it until it is complete.
      const staging = mkdtempSync(path.join(modelsDir, '.publish-'))
      const target = path.join(modelsDir, modelId)
      try {
        const file = path.join(staging, `${modelId}.pt`)
        copyFileSync(weights, file, constants.COPYFILE_FICLONE)
        const info = describe({ record, status: status!, modelId, name, base, manifest, bytes: statSync(file).size })
        writeFileSync(path.join(staging, 'model.json'), JSON.stringify(info, null, 2) + '\n')
        chmodSync(staging, 0o755)
        renameSync(staging, target)
        try {
          const project = repository().list().find((entry) => entry.id === projectId)!
          repository().update(projectId, { modelIds: [...new Set([...project.modelIds, modelId])] })
        } catch (error) {
          rmSync(target, { recursive: true, force: true })
          throw error
        }
      } catch (error) {
        console.error('A model could not be added from a training run', error)
        throw new ImageRequestError(500, 'The model could not be added to the library.')
      } finally {
        rmSync(staging, { recursive: true, force: true })
      }
      return view(record)
    },

    cancel(projectId: string, id: string): Run {
      const record = find(projectId, id)
      const folder = path.join(runs, record.id)
      const { state } = inspect(folder)
      if (!isActive(state)) throw new ImageRequestError(409, 'This training run is not running any more.')
      const file = path.join(folder, 'cancel')
      if (state !== 'cancelling') {
        writeFileSync(file, '')
      } else if (Date.now() - modified(file) > KILL_AFTER_MS) {
        const pid = readPid(folder)
        if (pid !== undefined && isAlive(pid)) kill(pid)
      }
      return view(record)
    },
  }
}

function readJsonFile(file: string): Record<string, any> | undefined {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'))
    return value && typeof value === 'object' ? value : undefined
  } catch {
    return undefined
  }
}

// The real path of a non-empty .pt file that stays inside `folder`.
function fileInside(folder: string, relative: string): string | undefined {
  try {
    const real = realpathSync(path.resolve(folder, relative))
    const inside = path.relative(realpathSync(folder), real)
    if (!inside || inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) return undefined
    const stats = statSync(real)
    return stats.isFile() && stats.size > 0 && real.toLowerCase().endsWith('.pt') ? real : undefined
  } catch {
    return undefined
  }
}

// A model id that predictionRequest accepts and that works as a folder name. Empty when nothing is left.
const slug = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+/, '').slice(0, 80).replace(/[._-]+$/, '')

// Every id in models/ and the catalog, in lower case: some disks ignore case.
function takenIds(root: string): Set<string> {
  const ids = entries(path.join(root, 'models'))
  for (const file of entries(path.join(root, 'model-info'))) {
    if (!file.endsWith('.json')) continue
    ids.push(file.slice(0, -'.json'.length))
    const id = readJsonFile(path.join(root, 'model-info', file))?.id
    if (typeof id === 'string') ids.push(id)
  }
  return new Set(ids.map((id) => id.toLowerCase()))
}

// What the base says about itself: its own model.json wins over the catalog, as in the app.
export const baseModel = (root: string, id: string) =>
  readJsonFile(path.join(root, 'models', id, 'model.json')) ?? readJsonFile(path.join(root, 'model-info', `${id}.json`))

// The classes and image counts of the export, from the copy of its manifest in the run folder.
function readDataset(file: string): { classes: string[]; train: number; val: number } | undefined {
  const manifest = readJsonFile(file)
  if (!Array.isArray(manifest?.classes) || !Array.isArray(manifest.images)) return undefined
  const classes = manifest.classes.map((entry: any) => entry?.name)
  if (!classes.length || !classes.every((entry: unknown) => typeof entry === 'string')) return undefined
  const count = (split: string) => manifest.images.filter((image: any) => image?.split === split).length
  return { classes, train: count('train'), val: count('val') }
}

// The new model's model.json (modelInfoSchema). It has no support block, so it inherits the base's.
function describe({ record, status, modelId, name, base, manifest, bytes }: {
  record: RunRecord; status: WorkerStatus; modelId: string; name: string
  base: Record<string, any>; manifest: { classes: string[]; train: number; val: number }; bytes: number
}) {
  const text = (value: unknown) => typeof value === 'string' && value ? value : 'Unknown'
  const baseName = typeof base.name === 'string' ? base.name : record.modelId
  const architecture = text(base.details?.architecture)
  const trainedAt = (status.finishedAt ?? status.updatedAt).slice(0, 10)
  const map = bestEpoch(status.metrics)?.map5095
  return {
    schemaVersion: 1,
    order: 1,
    id: modelId,
    name,
    type: 'detection',
    kind: 'trained',
    basedOn: record.modelId,
    description: `Fine-tuned from ${baseName}`,
    size: `${(bytes / (1024 * 1024)).toFixed(1)} MB`,
    ...(typeof base.family === 'string' ? { family: base.family } : {}),
    details: {
      summary: `Your detector, trained from ${baseName} on the dataset ${record.datasetName}.`,
      architecture: architecture === 'Unknown' || architecture.includes('fine-tuned') ? architecture : `${architecture}, fine-tuned`,
      parameters: text(base.details?.parameters),
      inputSize: `${record.imageSize} × ${record.imageSize}`,
      format: '.pt (PyTorch)',
      classes: manifest.classes.join(', '),
      license: text(base.details?.license),
      source: 'Trained in this app',
      // As a percentage, like the catalog's figures.
      ...(typeof map === 'number' ? { metric: { label: 'mAP50-95 (your validation set)', value: (map * 100).toFixed(1) } } : {}),
    },
    origin: {
      year: Number(trainedAt.slice(0, 4)),
      authors: `Trained by you from ${baseName}`,
      trainedOn: `Your dataset ${record.datasetName} (${manifest.train} training and ${manifest.val} validation images)`,
      trainedAt,
    },
    runId: record.id,
  }
}

const isActive = (state: RunState) => state === 'queued' || state === 'running' || state === 'cancelling'

// Where a run stands, from its folder alone.
function inspect(folder: string): { state: RunState; status?: WorkerStatus; error: string | null } {
  let status = readStatus(folder)
  const finished = () => status && status.state !== 'running'
    ? { state: status.state, status, error: status.error }
    : undefined
  const before = finished()
  if (before) return before

  const pid = readPid(folder)
  const alive = pid === undefined ? undefined : isAlive(pid)
  if (alive === false) {
    // It may have written its last status and left between the two looks.
    status = readStatus(folder) ?? status
    const after = finished()
    if (after) return after
  }

  const cancelled = existsSync(path.join(folder, 'cancel'))
  const stopped = (state: 'failed' | 'interrupted', message: string) => {
    const last = readLog(path.join(folder, 'log.txt')).trim().split('\n').pop()
    return { state, status, error: last ? `${message} Last output: ${last.slice(0, 500)}` : message }
  }
  if (alive === false) {
    // A killed worker can't remove its copy of the dataset.
    for (const name of ['dataset', 'ultralytics']) rmSync(path.join(folder, name), { recursive: true, force: true })
    if (cancelled) return { state: 'cancelled', status, error: null }
    if (status) return stopped('interrupted', 'Training stopped before it finished.')
    const said = readLog(path.join(folder, 'log.txt')).trim() !== ''
    return stopped(said ? 'failed' : 'interrupted', 'Training stopped before it started.')
  }
  if (status) {
    if (!(Date.now() - Date.parse(status.updatedAt) < SILENT_MS)) {
      return stopped('interrupted', 'Training has not reported anything for over 10 minutes.')
    }
  } else if (!(Date.now() - (modified(path.join(folder, 'pid')) || modified(path.join(folder, 'config.json'))) < STARTING_MS)) {
    return stopped('interrupted', existsSync(folder) ? 'Training never reported that it had started.' : 'The folder of this run is missing.')
  }
  return { state: cancelled ? 'cancelling' : status ? 'running' : 'queued', status, error: null }
}

// Undefined when there is none yet, or it can't be understood.
function readStatus(folder: string): WorkerStatus | undefined {
  try {
    return workerStatusSchema.safeParse(JSON.parse(readFileSync(path.join(folder, 'status.json'), 'utf8'))).data
  } catch {
    return undefined
  }
}

function readPid(folder: string): number | undefined {
  try {
    const pid = Number(readFileSync(path.join(folder, 'pid'), 'utf8'))
    // 0, 1 and negative numbers mean other things to kill().
    return Number.isInteger(pid) && pid > 1 ? pid : undefined
  } catch {
    return undefined
  }
}

// Node reaps its own finished children, unref'd ones too, so they don't go on looking alive.
function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

// The worker leads its own process group, so this takes its data loaders with it.
function kill(pid: number) {
  for (const target of [-pid, pid]) {
    try {
      process.kill(target, 'SIGKILL')
      return
    } catch {
      // No such group (or Windows): try the process alone. It may also be gone already.
    }
  }
}

function entries(folder: string): string[] {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

// 0 when the file isn't there.
function modified(file: string): number {
  try {
    return statSync(file).mtimeMs
  } catch {
    return 0
  }
}

// The end of the output as a terminal would show it: no colours, and only the last state of each progress line.
function readLog(file: string): string {
  let descriptor: number | undefined
  try {
    descriptor = openSync(file, 'r')
    const { size } = fstatSync(descriptor)
    const buffer = Buffer.alloc(Math.min(size, LOG_BYTES))
    const read = readSync(descriptor, buffer, 0, buffer.length, size - buffer.length)
    const text = buffer.toString('utf8', 0, read)
      // eslint-disable-next-line no-control-regex
      .replace(/\x1b(\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(\x07|\x1b\\)|[@-_])/g, '')
      .split('\n')
      .map((line) => line.split('\r').filter(Boolean).pop() ?? '')
      .join('\n')
    return text.slice(-LOG_CHARACTERS)
  } catch {
    return ''
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
  }
}

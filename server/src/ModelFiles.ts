import { randomBytes, randomUUID } from 'node:crypto'
import {
  chmodSync, constants, existsSync, lstatSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { mkdir, mkdtemp, open, rm, statfs } from 'node:fs/promises'
import path from 'node:path'
import {
  importRequest, modelId, renameRequest, type ChosenFile, type ModelUsage,
} from '../../client/src/data/modelFilesSchema.ts'
import { WEIGHT_EXTENSIONS } from '../../client/src/data/modelFilesSchema.ts'
import { defaultRunner, type Runner } from './process.ts'
import { ImageRequestError, runImageModule } from './ProjectImages.ts'
import type { ProjectRepository } from './ProjectRepository.ts'
import { trainingRuns } from './TrainingRuns.ts'

// The files of the models in models/: importing, renaming, what uses them and moving them to the Trash.
// The page only ever sends ids and a token; every path is worked out here. Downloads are in ModelDownloads.ts.

// A weights file bigger than this is not imported.
export const MAX_IMPORT_BYTES = 1024 ** 3
// Room that has to stay free on the disk after a download or an import.
export const SPARE_BYTES = 100 * 1024 * 1024
// How long a chosen file can wait before it has to be chosen again.
const TOKEN_MS = 60 * 60_000
// Ids that would be mistaken for a route under /api/models.
const RESERVED = ['downloads', 'import']
const WORK_PREFIXES = ['.download-', '.import-']

export type FreeBytes = (folder: string) => Promise<number>

export const freeBytes: FreeBytes = async (folder) => {
  const disk = await statfs(folder)
  return disk.bavail * disk.bsize
}

export function checkId(id: unknown): string {
  const parsed = modelId.safeParse(id)
  if (!parsed.success) throw new ImageRequestError(400, 'That is not a model id.')
  return parsed.data
}

export function entries(folder: string): string[] {
  try {
    return readdirSync(folder)
  } catch {
    return []
  }
}

export function readJsonFile(file: string): Record<string, any> | undefined {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'))
    return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
  } catch {
    return undefined
  }
}

export function catalogEntry(root: string, id: string): Record<string, any> | undefined {
  const file = `${id}.json`
  const folder = path.join(root, 'model-info')
  // Compared with the listing, so a disk that ignores case doesn't accept another spelling.
  if (!entries(folder).includes(file)) return undefined
  const entry = readJsonFile(path.join(folder, file))
  return entry?.id === id ? entry : undefined
}

// The model's own folder, or nothing when there is none. A link, a file or another spelling of the name is refused,
// so that nothing is ever written or removed anywhere but directly inside models/.
export function modelFolder(modelsDir: string, id: string): string | undefined {
  const match = entries(modelsDir).find((name) => name.toLowerCase() === id.toLowerCase())
  if (match === undefined) return undefined
  const folder = path.join(modelsDir, id)
  if (match !== id || !lstatSync(folder).isDirectory()) {
    throw new ImageRequestError(403, `models/${match} is not an ordinary folder named "${id}", so it was left alone.`)
  }
  return folder
}

export const hasWeights = (folder: string) =>
  entries(folder).some((name) => !name.startsWith('.') && WEIGHT_EXTENSIONS.some((extension) => name.toLowerCase().endsWith(extension)))

// A hidden folder inside models/ to build a file in: the app's scan skips it, and it is on the same disk
// as where it ends up, so it can be renamed into place. The process id says whose it is.
export async function workFolder(modelsDir: string, prefix: '.download-' | '.import-'): Promise<string> {
  await mkdir(modelsDir, { recursive: true })
  return mkdtemp(path.join(modelsDir, `${prefix}${process.pid}-`))
}

// Removes what a server that stopped half way left behind. A folder of a server that still runs is kept.
export function removeLeftovers(modelsDir: string) {
  for (const name of entries(modelsDir)) {
    const prefix = WORK_PREFIXES.find((entry) => name.startsWith(entry))
    if (!prefix) continue
    const pid = Number(name.slice(prefix.length).split('-')[0])
    if (Number.isInteger(pid) && pid > 1 && isAlive(pid)) continue
    try {
      rmSync(path.join(modelsDir, name), { recursive: true, force: true })
    } catch (error) {
      console.error('A partial model file could not be removed', error)
    }
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

const slug = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9._-]+/g, '-').replace(/^[._-]+/, '').slice(0, 70).replace(/[._-]+$/, '')

// An id no model folder or catalog file has, whatever the case of its letters.
function newId(root: string, name: string, used: string[]): string {
  const taken = new Set([...RESERVED, ...used.map((id) => id.toLowerCase())])
  for (const folder of entries(path.join(root, 'models'))) taken.add(folder.toLowerCase())
  for (const file of entries(path.join(root, 'model-info'))) {
    if (!file.endsWith('.json')) continue
    taken.add(file.slice(0, -'.json'.length).toLowerCase())
    const id = readJsonFile(path.join(root, 'model-info', file))?.id
    if (typeof id === 'string') taken.add(id.toLowerCase())
  }
  const base = slug(name) || 'model'
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}

export interface ModelFilesOptions {
  run?: Runner
  freeBytes?: FreeBytes
  maxImportBytes?: number
  // Whether a download of this model is waiting or going on, and to drop it from the list once the model is gone.
  downloading?: (id: string) => boolean
  forgetDownload?: (id: string) => void
}

export function modelFiles(projectRoot: string, runsDir: string, repository: () => ProjectRepository, options: ModelFilesOptions = {}) {
  const root = path.resolve(projectRoot)
  const modelsDir = path.join(root, 'models')
  const run = options.run ?? defaultRunner
  const free = options.freeBytes ?? freeBytes
  const maxBytes = options.maxImportBytes ?? MAX_IMPORT_BYTES
  const runs = trainingRuns(root, runsDir, repository)

  const chosen = new Map<string, { file: string; name: string; bytes: number; at: number }>()
  const removing = new Set<string>()
  let picking = false

  const usage = (id: string): ModelUsage => {
    const projects = repository().list()
    let count = 0
    let active = false
    for (const project of projects) {
      const used = repository().runs(project.id).filter((record) => record.modelId === id).length
      if (!used) continue
      count += used
      active ||= runs.list(project.id).some((entry) =>
        entry.modelId === id && ['queued', 'running', 'cancelling'].includes(entry.state))
    }
    return {
      projects: projects.filter((project) => project.modelIds.includes(id)).map(({ id, name }) => ({ id, name })),
      runs: count,
      active,
    }
  }

  // Trained models whose support and description lean on a model that only this folder describes.
  const dependents = (id: string): string[] => catalogEntry(root, id) ? [] : entries(modelsDir)
    .filter((name) => !name.startsWith('.') && name !== id)
    .flatMap((name) => {
      const info = readJsonFile(path.join(modelsDir, name, 'model.json'))
      return info?.basedOn === id ? [typeof info.name === 'string' ? info.name : name] : []
    })

  return {
    isRemoving: (id: string) => removing.has(id),

    usage: (id: string): ModelUsage => usage(checkId(id)),

    // Opens the system's file picker. The path stays here; the page gets a token for it.
    async choose(): Promise<{ file: ChosenFile | null }> {
      if (picking) throw new ImageRequestError(409, 'A file picker is already open.')
      picking = true
      try {
        const value = await runImageModule(root, run, ['file_manager.model_files', 'pick'], { timeout: 610_000 })
        if (value === null) return { file: null }
        if (typeof value !== 'string' || !path.isAbsolute(value)) {
          throw new ImageRequestError(502, 'The file picker returned an invalid reply.')
        }
        let file: string
        let stats
        try {
          file = realpathSync(value)
          stats = statSync(file)
        } catch {
          throw new ImageRequestError(404, 'The chosen file could not be read.')
        }
        if (!stats.isFile() || !value.toLowerCase().endsWith('.pt') || !file.toLowerCase().endsWith('.pt')) {
          throw new ImageRequestError(422, 'Choose a PyTorch weights file, ending in .pt.')
        }
        if (stats.size === 0) throw new ImageRequestError(422, 'The chosen file is empty.')
        if (stats.size > maxBytes) throw new ImageRequestError(413, 'The chosen file is too large to be a model (over 1 GB).')
        for (const [token, entry] of chosen) if (Date.now() - entry.at > TOKEN_MS) chosen.delete(token)
        const token = randomUUID()
        const name = path.basename(value)
        chosen.set(token, { file, name, bytes: stats.size, at: Date.now() })
        return { file: { token, name, bytes: stats.size } }
      } finally {
        picking = false
      }
    },

    // Copies the chosen file into a new model folder. The file is never opened as a model.
    async importModel(input: unknown): Promise<{ id: string }> {
      const parsed = importRequest.safeParse(input)
      if (!parsed.success) {
        throw new ImageRequestError(400, 'Give the model a name of up to 60 characters, pick what it is based on and confirm you trust the file.')
      }
      const { token, name, basedOn } = parsed.data
      const entry = chosen.get(token)
      if (!entry || Date.now() - entry.at > TOKEN_MS) throw new ImageRequestError(404, 'Choose the file again.')
      const base = catalogEntry(root, basedOn)
      if (!base || base.type !== 'detection' || (base.kind ?? 'standard') !== 'standard') {
        throw new ImageRequestError(422, 'Choose a detection model from the catalog as the base.')
      }
      // Taken now, so a second request can't import the same choice twice.
      chosen.delete(token)

      let staging: string | undefined
      try {
        staging = await workFolder(modelsDir, '.import-')
        if (await free(modelsDir) < entry.bytes + SPARE_BYTES) {
          throw new ImageRequestError(507, 'There is not enough free disk space to import this file.')
        }
        const copy = path.join(staging, 'weights')
        await copyRegularFile(entry.file, copy, entry.bytes)

        // Synchronous from here, so nothing else can take the id before the folder is in place.
        const id = newId(root, name, repository().usedModelIds())
        renameSync(copy, path.join(staging, `${id}.pt`))
        writeFileSync(path.join(staging, 'model.json'),
          JSON.stringify(describeImport({ id, name, basedOn, base, bytes: entry.bytes }), null, 2) + '\n')
        chmodSync(staging, 0o755)
        renameSync(staging, path.join(modelsDir, id))
        return { id }
      } catch (error) {
        chosen.set(token, entry)
        if (error instanceof ImageRequestError) throw error
        console.error('A model could not be imported', error)
        throw new ImageRequestError(500, 'The file could not be imported.')
      } finally {
        if (staging) await rm(staging, { recursive: true, force: true })
      }
    },

    // Only the name in the model's own model.json changes; the id and the folder stay.
    rename(id: string, input: unknown): { id: string; name: string } {
      checkId(id)
      const parsed = renameRequest.safeParse(input)
      if (!parsed.success) throw new ImageRequestError(400, 'Give the model a name of up to 60 characters.')
      const { name } = parsed.data
      const folder = modelFolder(modelsDir, id)
      if (!folder || removing.has(id)) throw new ImageRequestError(404, 'This model is not in the models folder.')
      const file = path.join(folder, 'model.json')
      if (!existsSync(file)) throw new ImageRequestError(409, 'This model is described by the catalog, so it can\'t be renamed.')
      const info = lstatSync(file).isFile() ? readJsonFile(file) : undefined
      if (!info) throw new ImageRequestError(409, 'The model.json of this model can\'t be read, so it was left as it is.')
      const temporary = path.join(folder, `.model.json.${randomBytes(6).toString('hex')}`)
      try {
        writeFileSync(temporary, JSON.stringify({ ...info, name }, null, 2) + '\n', { flag: 'wx' })
        renameSync(temporary, file)
      } finally {
        rmSync(temporary, { force: true })
      }
      return { id, name }
    },

    // Moves models/<id>/ to the operating system's Trash. Nothing is deleted for good.
    async remove(id: string): Promise<void> {
      checkId(id)
      if (removing.has(id)) throw new ImageRequestError(409, 'This model is already being removed.')
      const folder = modelFolder(modelsDir, id)
      if (!folder) throw new ImageRequestError(404, 'This model is not in the models folder.')
      if (options.downloading?.(id)) throw new ImageRequestError(409, 'This model is being downloaded. Cancel the download first.')
      if (usage(id).active) throw new ImageRequestError(409, 'A training run is using this model. Wait for it to finish or cancel it.')
      const needed = dependents(id)
      if (needed.length) {
        throw new ImageRequestError(409, `Other models were trained from this one and are described by it: ${needed.join(', ')}. Remove them first.`)
      }
      removing.add(id)
      try {
        await runImageModule(root, run, ['file_manager.model_files', 'trash', modelsDir, id], { timeout: 45_000 })
        if (existsSync(folder)) throw new ImageRequestError(500, 'The model is still there: it could not be moved to the Trash.')
        options.forgetDownload?.(id)
      } finally {
        removing.delete(id)
      }
    },
  }
}

// Copies an ordinary file of exactly `bytes` bytes. A link, a pipe or a file that changed since it was chosen is refused.
async function copyRegularFile(from: string, to: string, bytes: number) {
  const changed = () => new ImageRequestError(409, 'The chosen file changed or is gone. Choose it again.')
  const source = await open(from, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
    .catch(() => { throw changed() })
  try {
    const stats = await source.stat()
    if (!stats.isFile() || stats.size !== bytes) throw changed()
    const target = await open(to, 'wx', 0o644)
    try {
      const buffer = Buffer.alloc(1024 * 1024)
      let copied = 0
      for (;;) {
        const { bytesRead } = await source.read(buffer, 0, buffer.length)
        if (!bytesRead) break
        copied += bytesRead
        if (copied > bytes) throw changed()
        await target.writeFile(buffer.subarray(0, bytesRead))
      }
      if (copied !== bytes) throw changed()
    } finally {
      await target.close()
    }
  } finally {
    await source.close()
  }
}

// The new model's model.json (modelInfoSchema). It has no support block, so it inherits the base's.
function describeImport({ id, name, basedOn, base, bytes }: {
  id: string; name: string; basedOn: string; base: Record<string, any>; bytes: number
}) {
  const baseName = typeof base.name === 'string' ? base.name : basedOn
  return {
    schemaVersion: 1,
    order: 1,
    id,
    name,
    type: 'detection',
    kind: 'trained',
    basedOn,
    description: `Imported, based on ${baseName}`,
    size: `${(bytes / (1024 * 1024)).toFixed(1)} MB`,
    ...(typeof base.family === 'string' ? { family: base.family } : {}),
    details: {
      summary: `A model you imported, trained from ${baseName}.`,
      architecture: typeof base.details?.architecture === 'string' ? `${base.details.architecture}, fine-tuned` : 'Unknown',
      parameters: 'Unknown',
      inputSize: 'Unknown',
      format: '.pt (PyTorch)',
      classes: 'Unknown',
      license: typeof base.details?.license === 'string' ? base.details.license : 'Unknown',
      source: 'Imported from this computer',
    },
  }
}

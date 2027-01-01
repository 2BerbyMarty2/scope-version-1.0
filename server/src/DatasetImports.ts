import { createHash, randomUUID } from 'node:crypto'
import {
  copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync,
  statfsSync, writeFileSync,
} from 'node:fs'
import path from 'node:path'
import { validateStem } from '@scope/shared/deliveryNaming'
import {
  applyYoloLabelsRequest,
  batchRenameFilesRequest,
  deleteDatasetFilesRequest,
  deriveDatasetRequest,
  managedDirectoryId,
  managedDirectoryPath,
  mergeDatasetsRequest,
  migrateLinkedDirectoryRequest,
  renameDatasetFileRequest,
  renameDatasetRequest,
  startKaggleImportRequest,
  startLocalImportRequest,
  transferDatasetFilesRequest,
  type ApplyYoloLabelsReply,
  type BatchRenameFilesReply,
  type DeleteDatasetFilesReply,
  type ImportJob,
  type LocalImportScan,
  type ManagedDataset,
  type ManagedDatasetFile,
  type MergeDatasetsReply,
  type TransferDatasetFilesReply,
  type YoloLabelPreview,
} from '@scope/shared/managedDataSchema'
import { toPipeline } from '@scope/shared/preprocessSteps'
import { stillLeadsThere } from './folderGrants.ts'
import { kaggleAdapter, type KaggleAdapter } from './KaggleAdapter.ts'
import { ImageRequestError, projectImages, runImageModule } from './ProjectImages.ts'
import { ProjectError, ProjectRepository } from './ProjectRepository.ts'
import { defaultRunner, type Runner } from './process.ts'

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp'])
const PALETTE = ['#00805a', '#2563eb', '#d97706', '#dc2626', '#7c3aed', '#0891b2', '#db2777', '#65a30d']
const TOKEN_TTL_MS = 30 * 60_000
const HOUR = 60 * 60_000

const isImagePath = (rel: string) => {
  const dot = rel.lastIndexOf('.')
  return dot !== -1 && IMAGE_EXT.has(rel.slice(dot + 1).toLowerCase())
}

interface IndexEntry {
  path: string
  size: number
  sha256: string
}

interface RetrySource {
  kind: 'local' | 'kaggle'
  localPath?: string
  kaggle?: { owner: string; slug: string; version: number; license?: string; url?: string; expectedBytes?: number }
}

// Manages project-owned dataset copies (Plan 17.2 local imports + Plan 17.4 Kaggle downloads):
// staged copying, SHA-256 verification, atomic same-filesystem rename, SQLite indexing,
// crash reconciliation on startup, cancellation, retry, and validated YOLO label import.
export function datasetImports(
  projectRoot: string,
  workspaceRoot: string,
  databasePath: string,
  options: {
    run?: Runner
    kaggle?: KaggleAdapter
    readImages?: ReturnType<typeof projectImages>
    trashDataset?: (datasetsDir: string, datasetId: string) => Promise<void>
  } = {},
) {
  const run = options.run ?? defaultRunner
  const kaggle = options.kaggle ?? kaggleAdapter()
  const read = options.readImages ?? projectImages(projectRoot, run)
  const trashDataset = options.trashDataset ?? (async (datasetsDir: string, datasetId: string) => {
    await runImageModule(projectRoot, run, ['file_manager.dataset_files', 'trash', datasetsDir, datasetId], {
      timeout: 30_000,
    })
  })

  let repository: ProjectRepository | undefined
  const db = () => (repository ??= new ProjectRepository(databasePath, { create: false }))

  const activeJobs = new Map<string, { stop: AbortController; done: Promise<void> }>()
  const scanTokens = new Map<string, { realPath: string; folderName: string; expiresAt: number }>()
  const retrySources = new Map<string, RetrySource>()
  let picking = false
  let closed = false

  const datasetDir = (projectId: string, datasetId: string) =>
    path.join(workspaceRoot, 'projects', projectId, 'datasets', datasetId)
  const datasetFilesDir = (projectId: string, datasetId: string) =>
    path.join(datasetDir(projectId, datasetId), 'files')
  const stagingRoot = () => path.join(workspaceRoot, 'staging')
  const stagingDir = (jobId: string) => path.join(stagingRoot(), jobId)

  function workspaceFreeBytes(): number {
    try {
      mkdirSync(workspaceRoot, { recursive: true, mode: 0o700 })
      const stats = statfsSync(workspaceRoot)
      return Number(stats.bavail) * Number(stats.bsize)
    } catch {
      return 0
    }
  }

  function readIndex(folder: string): { entries: IndexEntry[]; imageCount: number; totalBytes: number; fingerprint: string } {
    const raw = JSON.parse(readFileSync(path.join(folder, 'index.json'), 'utf8')) as IndexEntry[]
    if (!Array.isArray(raw)) throw new Error('Invalid dataset index.json')
    const totalBytes = raw.reduce((sum, e) => sum + Number(e.size || 0), 0)
    const imageCount = raw.filter((e) => isImagePath(e.path)).length
    // Fingerprint matches Python's dataset_import.py.
    const fingerprint = createHash('sha256')
      .update(raw.map((e) => `${e.sha256} ${e.path}`).join('\n'))
      .digest('hex')
    return { entries: raw, imageCount, totalBytes, fingerprint }
  }

  // Reconciles jobs interrupted by a crash or restart, including a crash between rename and DB commit.
  function reconcile() {
    const repo = db()
    for (const job of repo.incompleteImportJobs()) {
      const finalDir = datasetDir(job.projectId, job.datasetId)
      const stage = stagingDir(job.id)
      const archive = `${stage}.zip`
      if (existsSync(path.join(finalDir, 'index.json'))) {
        try {
          const indexed = readIndex(finalDir)
          repo.commitDataset(job.projectId, {
            id: job.datasetId,
            name: job.name,
            sourceKind: job.kind,
            sourceRef: job.sourceRef,
            sourceVersion: job.sourceVersion,
            license: null,
            sourceUrl: job.kind === 'kaggle' ? `https://www.kaggle.com/datasets/${job.sourceRef}` : null,
            fingerprint: indexed.fingerprint,
            fileCount: indexed.entries.length,
            imageCount: indexed.imageCount,
            totalBytes: indexed.totalBytes,
          }, indexed.entries.map((entry) => ({
            relPath: entry.path,
            kind: isImagePath(entry.path) ? 'image' : 'other',
            size: entry.size,
            sha256: entry.sha256,
          })))
          repo.updateImportJob(job.id, {
            state: 'completed', phase: 'done', done: indexed.entries.length, total: indexed.entries.length,
            error: null, finishedAt: new Date().toISOString(),
          })
        } catch (error) {
          console.error('Could not finish reconciled dataset commit', error)
          repo.updateImportJob(job.id, {
            state: 'failed', error: 'Import was interrupted and could not be recovered.', finishedAt: new Date().toISOString(),
          })
        }
      } else {
        rmSync(stage, { recursive: true, force: true })
        rmSync(archive, { force: true })
        repo.updateImportJob(job.id, {
          state: 'failed', error: 'Import was interrupted before finishing. Retry to import again.', finishedAt: new Date().toISOString(),
        })
      }
    }
    // Remove leftover staging folders belonging to finished jobs only.
    if (existsSync(stagingRoot())) {
      const known = new Set(repo.allImportJobIds())
      for (const entry of readdirSync(stagingRoot())) {
        const jobId = entry.endsWith('.zip') ? entry.slice(0, -4) : entry
        if (activeJobs.has(jobId)) continue
        if (known.has(jobId)) {
          rmSync(path.join(stagingRoot(), entry), { recursive: true, force: true })
        }
      }
    }
  }

  function registerScanToken(realPath: string): string {
    const now = Date.now()
    for (const [k, v] of scanTokens) if (v.expiresAt <= now) scanTokens.delete(k)
    while (scanTokens.size >= 32) scanTokens.delete(scanTokens.keys().next().value!)
    const token = randomUUID()
    scanTokens.set(token, { realPath, folderName: path.basename(realPath) || 'dataset', expiresAt: now + TOKEN_TTL_MS })
    return token
  }

  async function scanLocalFolder(explicitPath?: string): Promise<LocalImportScan | { cancelled: true }> {
    let picked = explicitPath
    if (!picked) {
      if (picking) throw new ImageRequestError(409, 'A folder picker is already open.')
      picking = true
      try {
        const chosen = await read('pick', '') as string | null
        if (!chosen) return { cancelled: true }
        picked = chosen
      } finally {
        picking = false
      }
    }
    let realPath: string
    try {
      realPath = realpathSync(picked)
    } catch {
      throw new ImageRequestError(404, 'That folder is no longer available.')
    }
    mkdirSync(workspaceRoot, { recursive: true, mode: 0o700 })
    const reply = await runImageModule(projectRoot, run, ['file_manager.dataset_import', 'scan', realPath, workspaceRoot], {
      timeout: 5 * 60_000, maxBuffer: 8 * 1024 * 1024,
    }) as Omit<LocalImportScan, 'token' | 'suggestedName' | 'folderName'>
    const token = registerScanToken(realPath)
    const folderName = path.basename(realPath) || 'dataset'
    return { ...reply, token, folderName, suggestedName: folderName.slice(0, 80) }
  }

  function runJob(
    projectId: string,
    jobMeta: {
      kind: 'local' | 'kaggle' | 'derived'
      name: string
      sourceRef: string
      sourceVersion: string | null
      license: string | null
      sourceUrl: string | null
      parentDatasetId?: string | null
      recipeId?: string | null
      recipeName?: string | null
      recipeRevision?: number | null
      onCommitted?: (datasetId: string) => void
      retry: RetrySource
    },
    work: (
      stage: string,
      onProgress: (phase: string, done: number, total: number) => void,
      signal: AbortSignal,
    ) => Promise<{ fingerprint: string; images: number; files: number; bytes: number }>,
  ): ImportJob {
    if (closed) throw new ImageRequestError(503, 'The server is stopping.')
    const repo = db()
    if (!repo.list().some((p) => p.id === projectId)) {
      throw new ProjectError(404, 'This project no longer exists.')
    }
    const job: ImportJob = {
      id: randomUUID(),
      projectId,
      datasetId: randomUUID(),
      kind: jobMeta.kind,
      name: jobMeta.name,
      sourceRef: jobMeta.sourceRef,
      sourceVersion: jobMeta.sourceVersion,
      state: 'running',
      phase: jobMeta.kind === 'kaggle' ? 'download' : jobMeta.kind === 'derived' ? 'process' : 'copy',
      done: 0,
      total: 0,
      error: null,
      startedAt: new Date().toISOString(),
      finishedAt: null,
    }
    repo.createImportJob(job)
    retrySources.set(job.id, jobMeta.retry)

    const stop = new AbortController()
    const stage = stagingDir(job.id)
    const finalDir = datasetDir(projectId, job.datasetId)

    const done = (async () => {
      try {
        mkdirSync(stagingRoot(), { recursive: true, mode: 0o700 })
        const summary = await work(stage, (phase, current, total) => {
          repo.updateImportJob(job.id, { phase, done: current, total })
        }, stop.signal)

        if (stop.signal.aborted) throw new ImageRequestError(499, 'The import was cancelled.')
        repo.updateImportJob(job.id, { phase: 'commit' })

        // Read index before moving so we know every verified file.
        const rawIndex = JSON.parse(readFileSync(path.join(stage, 'index.json'), 'utf8')) as IndexEntry[]
        mkdirSync(path.dirname(finalDir), { recursive: true, mode: 0o700 })
        // Same-filesystem atomic rename inside the workspace.
        renameSync(stage, finalDir)

        repo.commitDataset(projectId, {
          id: job.datasetId,
          name: jobMeta.name,
          sourceKind: jobMeta.kind,
          sourceRef: jobMeta.sourceRef,
          sourceVersion: jobMeta.sourceVersion,
          license: jobMeta.license,
          sourceUrl: jobMeta.sourceUrl,
          fingerprint: summary.fingerprint,
          fileCount: rawIndex.length,
          imageCount: summary.images,
          totalBytes: summary.bytes,
          parentDatasetId: jobMeta.parentDatasetId ?? null,
          recipeId: jobMeta.recipeId ?? null,
          recipeName: jobMeta.recipeName ?? null,
          recipeRevision: jobMeta.recipeRevision ?? null,
        }, rawIndex.map((entry) => ({
          relPath: entry.path,
          kind: isImagePath(entry.path) ? 'image' : 'other',
          size: entry.size,
          sha256: entry.sha256,
        })))
        jobMeta.onCommitted?.(job.datasetId)

        repo.updateImportJob(job.id, {
          state: 'completed', phase: 'done', done: rawIndex.length, total: rawIndex.length,
          error: null, finishedAt: new Date().toISOString(),
        })
      } catch (error) {
        rmSync(stage, { recursive: true, force: true })
        rmSync(`${stage}.zip`, { force: true })
        if (stop.signal.aborted) {
          repo.updateImportJob(job.id, { state: 'cancelled', error: null, finishedAt: new Date().toISOString() })
        } else {
          const message = error instanceof ImageRequestError || error instanceof ProjectError
            ? error.message
            : 'The import failed.'
          repo.updateImportJob(job.id, { state: 'failed', error: message, finishedAt: new Date().toISOString() })
        }
      } finally {
        activeJobs.delete(job.id)
      }
    })()

    activeJobs.set(job.id, { stop, done })
    return job
  }

  function startLocal(projectId: string, input: unknown): ImportJob {
    const parsed = startLocalImportRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Choose a folder and give the dataset a name.')
    const entry = scanTokens.get(parsed.data.token)
    if (!entry || entry.expiresAt <= Date.now()) {
      throw new ImageRequestError(403, 'The selected folder grant expired. Pick the folder again.')
    }
    return startLocalFromPath(projectId, entry.realPath, parsed.data.name)
  }

  function startLocalFromPath(projectId: string, realPath: string, name: string): ImportJob {
    const folderName = path.basename(realPath) || name
    return runJob(
      projectId,
      {
        kind: 'local',
        name,
        sourceRef: folderName,
        sourceVersion: null,
        license: null,
        sourceUrl: null,
        retry: { kind: 'local', localPath: realPath },
      },
      async (stage, onProgress, signal) => {
        const reply = await runImageModule(projectRoot, run, ['file_manager.dataset_import', 'copy', realPath, workspaceRoot, stage], {
          timeout: 12 * HOUR, maxBuffer: 8 * 1024 * 1024, signal,
          onErrorLine: (line) => {
            try {
              const p = JSON.parse(line) as { done?: number; total?: number }
              if (Number.isSafeInteger(p.done) && Number.isSafeInteger(p.total)) onProgress('copy', p.done!, p.total!)
            } catch { /* ignore non-JSON stderr */ }
          },
        }) as { fingerprint: string; images: number; files: number; bytes: number }
        return reply
      },
    )
  }

  function startKaggle(projectId: string, input: unknown): ImportJob {
    const parsed = startKaggleImportRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Check the Kaggle dataset owner, name and version.')
    const { owner, slug, version, name, license, url, expectedBytes } = parsed.data
    if (expectedBytes && expectedBytes * 2 + 16 * 1024 * 1024 > workspaceFreeBytes()) {
      throw new ImageRequestError(507, 'Not enough free disk space in the workspace for the archive and extracted dataset.')
    }
    return startKagglePinned(projectId, { owner, slug, version, name, license, url, expectedBytes })
  }

  function startKagglePinned(
    projectId: string,
    params: { owner: string; slug: string; version: number; name: string; license?: string; url?: string; expectedBytes?: number },
  ): ImportJob {
    const ref = `${params.owner}/${params.slug}`
    return runJob(
      projectId,
      {
        kind: 'kaggle',
        name: params.name,
        sourceRef: ref,
        sourceVersion: String(params.version),
        license: params.license ?? null,
        sourceUrl: params.url ?? `https://www.kaggle.com/datasets/${params.owner}/${params.slug}`,
        retry: {
          kind: 'kaggle',
          kaggle: {
            owner: params.owner, slug: params.slug, version: params.version,
            license: params.license, url: params.url, expectedBytes: params.expectedBytes,
          },
        },
      },
      async (stage, onProgress, signal) => {
        const archivePath = `${stage}.zip`
        try {
          await kaggle.downloadArchive(
            params.owner, params.slug, params.version, archivePath,
            (doneBytes, totalBytes) => onProgress('download', doneBytes, totalBytes),
            signal,
          )
          if (signal.aborted) throw new ImageRequestError(499, 'The download was cancelled.')
          onProgress('extract', 0, 0)
          const reply = await runImageModule(projectRoot, run, ['file_manager.dataset_import', 'extract', archivePath, workspaceRoot, stage], {
            timeout: 12 * HOUR, maxBuffer: 8 * 1024 * 1024, signal,
            onErrorLine: (line) => {
              try {
                const p = JSON.parse(line) as { done?: number; total?: number }
                if (Number.isSafeInteger(p.done) && Number.isSafeInteger(p.total)) onProgress('extract', p.done!, p.total!)
              } catch { /* ignore */ }
            },
          }) as { fingerprint: string; images: number; files: number; bytes: number }
          return reply
        } finally {
          rmSync(archivePath, { force: true })
        }
      },
    )
  }

  function cancel(projectId: string, jobId: string): ImportJob {
    const job = db().importJob(jobId)
    if (!job || job.projectId !== projectId) throw new ProjectError(404, 'This import job does not exist.')
    const active = activeJobs.get(jobId)
    if (active) {
      db().updateImportJob(jobId, { state: 'cancelling' })
      active.stop.abort()
    }
    return db().importJob(jobId)!
  }

  function retry(projectId: string, jobId: string): ImportJob {
    const job = db().importJob(jobId)
    if (!job || job.projectId !== projectId) throw new ProjectError(404, 'This import job does not exist.')
    if (job.state === 'running' || job.state === 'cancelling') {
      throw new ProjectError(409, 'This import is still running.')
    }
    const saved = retrySources.get(jobId)
    if (job.kind === 'kaggle') {
      const [owner, slug] = job.sourceRef.split('/')
      const version = Number(job.sourceVersion ?? 1)
      if (!owner || !slug || !Number.isSafeInteger(version) || version < 1) {
        throw new ProjectError(400, 'This Kaggle import cannot be retried automatically. Browse Kaggle and select it again.')
      }
      return startKagglePinned(projectId, {
        owner, slug, version, name: job.name,
        license: saved?.kaggle?.license, url: saved?.kaggle?.url, expectedBytes: saved?.kaggle?.expectedBytes,
      })
    }
    if (!saved?.localPath || !existsSync(saved.localPath)) {
      throw new ProjectError(409, 'Pick the local folder again to retry this import.')
    }
    return startLocalFromPath(projectId, saved.localPath, job.name)
  }

  async function previewYoloLabels(projectId: string, datasetId: string): Promise<YoloLabelPreview> {
    const repo = db()
    repo.datasetRecord(projectId, datasetId)
    const files = repo.datasetFiles(projectId, datasetId).map((f) => f.relPath)
    const filesRoot = datasetFilesDir(projectId, datasetId)
    const reply = await runImageModule(projectRoot, run, ['file_manager.yolo_labels', 'preview', filesRoot], {
      timeout: 5 * 60_000, maxBuffer: 16 * 1024 * 1024,
      input: JSON.stringify({ files }),
    }) as Omit<YoloLabelPreview, 'datasetId' | 'alreadyReviewedMatches' | 'existingClasses'>
    const reviews = repo.imageReviews({
      projectId, directoryId: managedDirectoryId(datasetId), directoryPath: managedDirectoryPath(datasetId),
    })
    return {
      datasetId,
      ...reply,
      alreadyReviewedMatches: reviews.length,
      existingClasses: repo.annotationClasses(projectId),
    }
  }

  async function applyYoloLabels(projectId: string, datasetId: string, input: unknown): Promise<ApplyYoloLabelsReply> {
    const parsed = applyYoloLabelsRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Check the class mapping before applying labels.')
    const repo = db()
    repo.datasetRecord(projectId, datasetId)
    const files = repo.datasetFiles(projectId, datasetId).map((f) => f.relPath)
    const filesRoot = datasetFilesDir(projectId, datasetId)
    const reply = await runImageModule(projectRoot, run, ['file_manager.yolo_labels', 'extract', filesRoot], {
      timeout: 10 * 60_000, maxBuffer: 29 * 1024 * 1024,
      input: JSON.stringify({ files }),
    }) as {
      entries: {
        relPath: string
        fingerprint: string
        width: number
        height: number
        sourceRevision: string
        boxes: [number, number, number, number, number][]
      }[]
    }

    const classes = [...repo.annotationClasses(projectId)]
    const byId = new Set(classes.map((c) => c.id))
    const byName = new Map(classes.map((c) => [c.name.toLowerCase(), c.id]))
    const resolvedClassIds = new Map<number, string>()
    let classesCreated = 0

    for (const [idxStr, mapping] of Object.entries(parsed.data.classMap)) {
      const idx = Number(idxStr)
      if (mapping.mode === 'skip') continue
      if (mapping.mode === 'existing') {
        if (!byId.has(mapping.classId)) throw new ImageRequestError(400, 'Selected class no longer exists.')
        resolvedClassIds.set(idx, mapping.classId)
      } else {
        const existingId = byName.get(mapping.name.toLowerCase())
        if (existingId) {
          resolvedClassIds.set(idx, existingId)
        } else {
          const created = { id: randomUUID(), name: mapping.name, color: PALETTE[classes.length % PALETTE.length] }
          classes.push(created)
          byId.add(created.id)
          byName.set(created.name.toLowerCase(), created.id)
          resolvedClassIds.set(idx, created.id)
          classesCreated++
        }
      }
    }

    const toApply = reply.entries
      .map((entry) => ({
        relPath: entry.relPath,
        fingerprint: entry.fingerprint,
        width: entry.width,
        height: entry.height,
        sourceRevision: entry.sourceRevision,
        boxes: entry.boxes.flatMap(([clsIdx, x, y, width, height]) => {
          const classId = resolvedClassIds.get(clsIdx)
          return classId ? [{ id: randomUUID(), classId, x, y, width, height }] : []
        }),
      }))
      .filter((entry) => entry.boxes.length > 0 || parsed.data.markEmptyAsReviewed)

    const applied = repo.applyYoloLabels(projectId, datasetId, classes, toApply, parsed.data.overwriteReviewed)
    return { ...applied, classesCreated }
  }

  async function removeDataset(projectId: string, datasetId: string, busyReason?: string) {
    if (busyReason) throw new ProjectError(409, busyReason)
    if (busy(projectId)) throw new ProjectError(409, 'Wait for the current dataset import to finish or cancel it first.')
    const repo = db()
    repo.datasetRecord(projectId, datasetId)
    const folder = datasetDir(projectId, datasetId)
    if (existsSync(folder)) {
      await trashDataset(path.dirname(folder), datasetId)
    }
    repo.removeDataset(projectId, datasetId)
  }

  function busy(projectId: string): boolean {
    for (const job of db().importJobs(projectId)) {
      if (activeJobs.has(job.id)) return true
    }
    return false
  }

  // Called once storage routes initialize to recover any interrupted imports.
  try {
    if (existsSync(databasePath)) reconcile()
  } catch (error) {
    console.error('Could not reconcile import jobs on startup', error)
  }

  async function close() {
    closed = true
    for (const { stop } of activeJobs.values()) stop.abort()
    await Promise.race([
      Promise.all([...activeJobs.values()].map((e) => e.done)),
      new Promise((resolve) => setTimeout(resolve, 5000).unref()),
    ])
    repository?.close()
    repository = undefined
  }

  // Migrates an existing remembered linked directory into project-owned storage and remaps labels & graph nodes (Plan 19.2 / 17.3).
  function migrateLinked(projectId: string, input: unknown): ImportJob {
    const parsed = migrateLinkedDirectoryRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Choose the linked folder and a name for the copy.')
    const { directoryId, name, removeLink } = parsed.data
    const repo = db()
    const saved = repo.rememberedFolder(projectId, directoryId)
    if (!saved || !stillLeadsThere(saved)) {
      throw new ImageRequestError(403, 'Confirm read access to this folder in the Editor first so it can be copied safely.')
    }
    const realPath = realpathSync(saved.root)
    return runJob(
      projectId,
      {
        kind: 'local',
        name,
        sourceRef: path.basename(realPath) || name,
        sourceVersion: null,
        license: null,
        sourceUrl: null,
        onCommitted: (datasetId) => {
          repo.remapLinkedToManaged(projectId, directoryId, saved.path, datasetId, removeLink)
        },
        retry: { kind: 'local', localPath: realPath },
      },
      async (stage, onProgress, signal) => {
        const reply = await runImageModule(projectRoot, run, ['file_manager.dataset_import', 'copy', realPath, workspaceRoot, stage], {
          timeout: 12 * HOUR, maxBuffer: 8 * 1024 * 1024, signal,
          onErrorLine: (line) => {
            try {
              const p = JSON.parse(line) as { done?: number; total?: number }
              if (Number.isSafeInteger(p.done) && Number.isSafeInteger(p.total)) onProgress('copy', p.done!, p.total!)
            } catch { /* ignore */ }
          },
        }) as { fingerprint: string; images: number; files: number; bytes: number }
        return reply
      },
    )
  }

  // Materializes a derived managed dataset from a source managed dataset + pinned recipe revision (Plan 19.2 / 18.3).
  function startDerived(projectId: string, input: unknown): ImportJob {
    const parsed = deriveDatasetRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Choose a dataset, a saved recipe and a name for the processed set.')
    const { sourceDatasetId, recipeId, recipeRevision, name } = parsed.data
    const repo = db()
    const source = repo.datasetRecord(projectId, sourceDatasetId)
    const recipe = repo.recipes(projectId).find((r) => r.id === recipeId)
    if (!recipe) throw new ProjectError(404, 'This recipe no longer exists.')
    const revEntry = repo.recipeRevisions(projectId, recipeId).find((r) => r.revision === recipeRevision)
    if (!revEntry) throw new ProjectError(409, 'That recipe version is no longer available.')
    const pipeline = toPipeline(revEntry.steps)
    if (!pipeline.length) throw new ImageRequestError(422, 'Enable at least one step in the recipe before creating a processed set.')
    const sourceFiles = datasetFilesDir(projectId, source.id)
    if (!existsSync(sourceFiles)) throw new ImageRequestError(404, 'The source dataset files are missing.')

    return runJob(
      projectId,
      {
        kind: 'derived',
        name,
        sourceRef: source.name,
        sourceVersion: `v${recipeRevision}`,
        license: source.license,
        sourceUrl: source.sourceUrl,
        parentDatasetId: source.id,
        recipeId: recipe.id,
        recipeName: recipe.name,
        recipeRevision,
        retry: { kind: 'local' },
      },
      async (stage, onProgress, signal) => {
        const reply = await runImageModule(projectRoot, run, ['file_manager.dataset_import', 'derive', sourceFiles, workspaceRoot, stage], {
          timeout: 12 * HOUR, maxBuffer: 8 * 1024 * 1024, signal,
          input: JSON.stringify({ steps: pipeline }),
          onErrorLine: (line) => {
            try {
              const p = JSON.parse(line) as { done?: number; total?: number }
              if (Number.isSafeInteger(p.done) && Number.isSafeInteger(p.total)) onProgress('process', p.done!, p.total!)
            } catch { /* ignore */ }
          },
        }) as { fingerprint: string; images: number; files: number; bytes: number }
        return reply
      },
    )
  }

  function renameDataset(projectId: string, datasetId: string, input: unknown): ManagedDataset {
    const parsed = renameDatasetRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Give the dataset a name of up to 80 characters.')
    return db().renameDataset(projectId, datasetId, parsed.data.name)
  }

  function renameDatasetFile(projectId: string, datasetId: string, fileId: string, input: unknown): ManagedDatasetFile {
    const parsed = renameDatasetFileRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Enter a valid filename.')
    const repo = db()
    const files = repo.datasetFiles(projectId, datasetId)
    const target = files.find((f) => f.id === fileId)
    if (!target) throw new ProjectError(404, 'This file does not exist in the dataset.')

    const lastSlash = target.relPath.lastIndexOf('/')
    const dirPart = lastSlash >= 0 ? target.relPath.slice(0, lastSlash) : ''
    const oldBase = lastSlash >= 0 ? target.relPath.slice(lastSlash + 1) : target.relPath
    const oldExt = path.extname(oldBase)
    let requested = parsed.data.newName.trim()
    if (requested.includes('/') || requested.includes('\\') || requested.includes('\0')) {
      throw new ImageRequestError(400, 'Enter a filename without folder separators.')
    }
    // Preserve original extension if user omitted it; reject changing image extension to an unsupported one.
    const reqExt = path.extname(requested)
    if (!reqExt && oldExt) requested += oldExt
    else if (oldExt && reqExt.toLowerCase() !== oldExt.toLowerCase()) {
      throw new ImageRequestError(400, `Keep the original ${oldExt} file extension when renaming.`)
    }
    const stem = requested.slice(0, requested.length - path.extname(requested).length)
    const stemError = validateStem(stem)
    if (stemError) throw new ImageRequestError(400, stemError)

    const newRelPath = dirPart ? `${dirPart}/${requested}` : requested
    if (newRelPath === target.relPath) return target

    const filesRoot = realpathSync(datasetFilesDir(projectId, datasetId))
    const oldAbs = path.join(filesRoot, ...target.relPath.split('/'))
    const newAbs = path.join(filesRoot, ...newRelPath.split('/'))
    if (!existsSync(oldAbs)) throw new ImageRequestError(404, 'The file is missing from workspace storage.')
    if (existsSync(newAbs) && target.relPath.toLowerCase() !== newRelPath.toLowerCase()) {
      throw new ProjectError(409, 'Another file already has that name.')
    }

    const updated = repo.renameDatasetFileRecord(projectId, datasetId, fileId, newRelPath)
    try {
      renameSync(oldAbs, newAbs)
      // Keep index.json consistent on disk too.
      const indexFile = path.join(datasetDir(projectId, datasetId), 'index.json')
      if (existsSync(indexFile)) {
        const index = JSON.parse(readFileSync(indexFile, 'utf8')) as IndexEntry[]
        for (const entry of index) if (entry.path === target.relPath) entry.path = newRelPath
        writeFileSync(indexFile, JSON.stringify(index))
      }
    } catch (error) {
      // Roll back DB rename if filesystem rename failed.
      repo.renameDatasetFileRecord(projectId, datasetId, fileId, target.relPath)
      throw error
    }
    return updated
  }

  function pruneEmptyParents(startDir: string, stopDir: string) {
    let cur = startDir
    while (cur !== stopDir && cur.startsWith(stopDir + path.sep)) {
      try {
        rmdirSync(cur)
      } catch {
        break
      }
      cur = path.dirname(cur)
    }
  }

  function writeIndexFromFiles(projectId: string, datasetId: string, files: ManagedDatasetFile[]) {
    const indexFile = path.join(datasetDir(projectId, datasetId), 'index.json')
    const entries: IndexEntry[] = files.map((f) => ({ path: f.relPath, size: f.size, sha256: f.sha256 }))
    writeFileSync(indexFile, JSON.stringify(entries))
  }

  function normalizeSubfolder(raw: string): string {
    const cleaned = raw.trim().replace(/^\/+|\/+$/g, '')
    if (!cleaned) return ''
    if (cleaned.includes('\\') || cleaned.includes('\0')) {
      throw new ImageRequestError(400, 'Use forward slashes (/) for subfolders.')
    }
    const parts = cleaned.split('/')
    for (const part of parts) {
      if (!part || part === '.' || part === '..') {
        throw new ImageRequestError(400, 'Enter a valid subfolder name.')
      }
      const err = validateStem(part)
      if (err) throw new ImageRequestError(400, err)
    }
    return parts.join('/')
  }

  function disambiguateRelPath(desired: string, usedLower: Set<string>): string {
    if (!usedLower.has(desired.toLowerCase())) {
      usedLower.add(desired.toLowerCase())
      return desired
    }
    const lastSlash = desired.lastIndexOf('/')
    const dir = lastSlash >= 0 ? desired.slice(0, lastSlash) : ''
    const base = lastSlash >= 0 ? desired.slice(lastSlash + 1) : desired
    const ext = path.extname(base)
    const stem = ext ? base.slice(0, -ext.length) : base
    for (let n = 2; n < 100_000; n++) {
      const candidate = dir ? `${dir}/${stem} (${n})${ext}` : `${stem} (${n})${ext}`
      if (!usedLower.has(candidate.toLowerCase())) {
        usedLower.add(candidate.toLowerCase())
        return candidate
      }
    }
    const fallback = `${dir ? `${dir}/` : ''}${stem}-${randomUUID().slice(0, 8)}${ext}`
    usedLower.add(fallback.toLowerCase())
    return fallback
  }

  function getDatasetFilePath(projectId: string, datasetId: string, fileId: string): { absPath: string; file: ManagedDatasetFile } {
    const repo = db()
    const file = repo.datasetFiles(projectId, datasetId).find((f) => f.id === fileId)
    if (!file) throw new ProjectError(404, 'This file does not exist in the dataset.')
    const filesRoot = realpathSync(datasetFilesDir(projectId, datasetId))
    const absPath = path.join(filesRoot, ...file.relPath.split('/'))
    if (!existsSync(absPath)) throw new ImageRequestError(404, 'The file is missing from workspace storage.')
    return { absPath, file }
  }

  async function deleteDatasetFiles(projectId: string, datasetId: string, input: unknown): Promise<DeleteDatasetFilesReply> {
    const parsed = deleteDatasetFilesRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Select at least one file to remove.')
    const repo = db()
    const allFiles = repo.datasetFiles(projectId, datasetId)
    const wanted = new Set(parsed.data.fileIds)
    const targets = allFiles.filter((f) => wanted.has(f.id))
    if (targets.length === 0) throw new ProjectError(404, 'None of the selected files exist in this dataset.')

    const dsDir = path.join(workspaceRoot, 'projects', projectId, 'datasets')
    await runImageModule(projectRoot, run, ['file_manager.dataset_files', 'trash-files', dsDir, datasetId], {
      timeout: 5 * 60_000,
      maxBuffer: 8 * 1024 * 1024,
      input: JSON.stringify({ paths: targets.map((t) => t.relPath) }),
    })

    const reply = repo.deleteDatasetFileRecords(projectId, datasetId, targets.map((t) => t.id))
    writeIndexFromFiles(projectId, datasetId, repo.datasetFiles(projectId, datasetId))
    return reply
  }

  function batchRenameDatasetFiles(projectId: string, datasetId: string, input: unknown): BatchRenameFilesReply {
    const parsed = batchRenameFilesRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Check the batch rename settings and try again.')
    const repo = db()
    const allFiles = repo.datasetFiles(projectId, datasetId)
    const byId = new Map(allFiles.map((f) => [f.id, f]))
    const selected: ManagedDatasetFile[] = []
    const seen = new Set<string>()
    for (const id of parsed.data.fileIds) {
      if (seen.has(id)) continue
      const f = byId.get(id)
      if (!f) throw new ProjectError(404, 'One or more selected files no longer exist.')
      seen.add(id)
      selected.push(f)
    }

    const moves: { fileId: string; oldRelPath: string; newRelPath: string }[] = []
    if (parsed.data.mode === 'subfolder') {
      const folder = normalizeSubfolder(parsed.data.subfolder)
      for (const file of selected) {
        const lastSlash = file.relPath.lastIndexOf('/')
        const base = lastSlash >= 0 ? file.relPath.slice(lastSlash + 1) : file.relPath
        const newRelPath = folder ? `${folder}/${base}` : base
        if (newRelPath !== file.relPath) {
          moves.push({ fileId: file.id, oldRelPath: file.relPath, newRelPath })
        }
      }
    } else {
      const stemError = validateStem(parsed.data.prefix)
      if (stemError) throw new ImageRequestError(400, stemError)
      const { prefix, startAt, padWidth } = parsed.data
      selected.forEach((file, idx) => {
        const lastSlash = file.relPath.lastIndexOf('/')
        const dir = lastSlash >= 0 ? file.relPath.slice(0, lastSlash) : ''
        const base = lastSlash >= 0 ? file.relPath.slice(lastSlash + 1) : file.relPath
        const ext = path.extname(base)
        const num = String(startAt + idx).padStart(padWidth, '0')
        const nextBase = `${prefix}${num}${ext}`
        const newRelPath = dir ? `${dir}/${nextBase}` : nextBase
        if (newRelPath !== file.relPath) {
          moves.push({ fileId: file.id, oldRelPath: file.relPath, newRelPath })
        }
      })
    }

    if (moves.length === 0) return { renamed: 0, files: allFiles }

    const movedIds = new Set(moves.map((m) => m.fileId))
    const occupied = new Set(allFiles.filter((f) => !movedIds.has(f.id)).map((f) => f.relPath.toLowerCase()))
    for (const move of moves) {
      const key = move.newRelPath.toLowerCase()
      if (occupied.has(key)) {
        throw new ProjectError(409, `Target path "${move.newRelPath}" conflicts with another file in this dataset.`)
      }
      occupied.add(key)
    }

    const filesRoot = realpathSync(datasetFilesDir(projectId, datasetId))
    // Two-pass disk rename through unique temp names so swaps/shifts never collide.
    const staged = moves.map((m) => {
      const oldAbs = path.join(filesRoot, ...m.oldRelPath.split('/'))
      const newAbs = path.join(filesRoot, ...m.newRelPath.split('/'))
      const tmpAbs = path.join(filesRoot, `.scope-rename-${randomUUID()}`)
      if (!existsSync(oldAbs)) throw new ImageRequestError(404, `Missing file on disk: ${m.oldRelPath}`)
      return { ...m, oldAbs, newAbs, tmpAbs }
    })

    const movedToTmp: typeof staged = []
    const movedToFinal: typeof staged = []
    try {
      for (const s of staged) {
        renameSync(s.oldAbs, s.tmpAbs)
        movedToTmp.push(s)
      }
      for (const s of staged) {
        mkdirSync(path.dirname(s.newAbs), { recursive: true })
        renameSync(s.tmpAbs, s.newAbs)
        movedToFinal.push(s)
      }
      for (const s of staged) {
        pruneEmptyParents(path.dirname(s.oldAbs), filesRoot)
      }
    } catch (error) {
      // Best-effort rollback on disk.
      for (const s of movedToFinal.reverse()) {
        try {
          mkdirSync(path.dirname(s.oldAbs), { recursive: true })
          renameSync(s.newAbs, s.oldAbs)
        } catch { /* ignore */ }
      }
      for (const s of movedToTmp.reverse()) {
        if (existsSync(s.tmpAbs)) {
          try { renameSync(s.tmpAbs, s.oldAbs) } catch { /* ignore */ }
        }
      }
      throw error
    }

    const updatedFiles = repo.batchRenameDatasetFileRecords(projectId, datasetId, moves)
    writeIndexFromFiles(projectId, datasetId, updatedFiles)
    return { renamed: moves.length, files: updatedFiles }
  }

  function transferDatasetFiles(projectId: string, sourceDatasetId: string, input: unknown): TransferDatasetFilesReply {
    const parsed = transferDatasetFilesRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Check the transfer options and try again.')
    const repo = db()
    const sourceDataset = repo.datasetRecord(projectId, sourceDatasetId)
    const sourceFiles = repo.datasetFiles(projectId, sourceDatasetId)
    const wanted = new Set(parsed.data.fileIds)
    const selected = sourceFiles.filter((f) => wanted.has(f.id))
    if (selected.length === 0) throw new ProjectError(404, 'None of the selected files exist in this dataset.')

    let targetDatasetId: string
    let createdNew = false
    if (parsed.data.target.kind === 'existing') {
      targetDatasetId = parsed.data.target.datasetId
      if (targetDatasetId === sourceDatasetId) {
        throw new ImageRequestError(400, 'Choose a different target dataset.')
      }
      repo.datasetRecord(projectId, targetDatasetId)
    } else {
      targetDatasetId = randomUUID()
      createdNew = true
      const dstFilesDir = datasetFilesDir(projectId, targetDatasetId)
      mkdirSync(dstFilesDir, { recursive: true })
      repo.commitDataset(projectId, {
        id: targetDatasetId,
        name: parsed.data.target.name,
        sourceKind: 'local',
        sourceRef: sourceDataset.name,
        sourceVersion: null,
        license: sourceDataset.license,
        sourceUrl: sourceDataset.sourceUrl,
        fingerprint: createHash('sha256').digest('hex'),
        fileCount: 0,
        imageCount: 0,
        totalBytes: 0,
      }, [])
    }

    const targetExisting = repo.datasetFiles(projectId, targetDatasetId)
    const targetShas = new Set(targetExisting.map((f) => f.sha256))
    const usedLower = new Set(targetExisting.map((f) => f.relPath.toLowerCase()))

    const srcRoot = realpathSync(datasetFilesDir(projectId, sourceDatasetId))
    const dstRoot = realpathSync(datasetFilesDir(projectId, targetDatasetId))

    let skippedDuplicates = 0
    const planned: {
      sourceFileId: string
      oldRelPath: string
      newRelPath: string
      kind: 'image' | 'other'
      size: number
      sha256: string
      srcAbs: string
      dstAbs: string
    }[] = []

    for (const file of selected) {
      if (parsed.data.skipDuplicates && targetShas.has(file.sha256)) {
        skippedDuplicates++
        continue
      }
      targetShas.add(file.sha256)
      const newRelPath = disambiguateRelPath(file.relPath, usedLower)
      const srcAbs = path.join(srcRoot, ...file.relPath.split('/'))
      const dstAbs = path.join(dstRoot, ...newRelPath.split('/'))
      if (!existsSync(srcAbs)) throw new ImageRequestError(404, `Missing file on disk: ${file.relPath}`)
      planned.push({
        sourceFileId: file.id,
        oldRelPath: file.relPath,
        newRelPath,
        kind: file.kind,
        size: file.size,
        sha256: file.sha256,
        srcAbs,
        dstAbs,
      })
    }

    if (planned.length === 0) {
      if (createdNew) {
        repo.removeDataset(projectId, targetDatasetId)
        rmSync(datasetDir(projectId, targetDatasetId), { recursive: true, force: true })
        throw new ProjectError(409, 'All selected files were skipped as duplicates.')
      }
      return {
        transferred: 0,
        skippedDuplicates,
        sourceDataset: repo.datasetRecord(projectId, sourceDatasetId),
        targetDataset: repo.datasetRecord(projectId, targetDatasetId),
      }
    }

    const copiedPaths: string[] = []
    try {
      for (const item of planned) {
        mkdirSync(path.dirname(item.dstAbs), { recursive: true })
        copyFileSync(item.srcAbs, item.dstAbs)
        copiedPaths.push(item.dstAbs)
      }
      const result = repo.transferDatasetFileRecords(
        projectId,
        sourceDatasetId,
        targetDatasetId,
        parsed.data.mode,
        planned,
        parsed.data.includeAnnotations,
      )
      if (parsed.data.mode === 'move') {
        for (const item of planned) {
          rmSync(item.srcAbs, { force: true })
          pruneEmptyParents(path.dirname(item.srcAbs), srcRoot)
        }
        writeIndexFromFiles(projectId, sourceDatasetId, repo.datasetFiles(projectId, sourceDatasetId))
      }
      writeIndexFromFiles(projectId, targetDatasetId, repo.datasetFiles(projectId, targetDatasetId))
      return {
        transferred: planned.length,
        skippedDuplicates,
        sourceDataset: result.sourceDataset,
        targetDataset: result.targetDataset,
      }
    } catch (error) {
      for (const p of copiedPaths) {
        try { rmSync(p, { force: true }) } catch { /* ignore */ }
      }
      if (createdNew) {
        try { repo.removeDataset(projectId, targetDatasetId) } catch { /* ignore */ }
        rmSync(datasetDir(projectId, targetDatasetId), { recursive: true, force: true })
      }
      throw error
    }
  }

  function mergeDatasets(projectId: string, input: unknown): MergeDatasetsReply {
    const parsed = mergeDatasetsRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Select at least two datasets and enter a name.')
    const repo = db()
    const uniqueIds = [...new Set(parsed.data.sourceDatasetIds)]
    if (uniqueIds.length < 2) throw new ImageRequestError(400, 'Select at least two different datasets to merge.')

    const sources = uniqueIds.map((id) => ({
      dataset: repo.datasetRecord(projectId, id),
      files: repo.datasetFiles(projectId, id),
      root: realpathSync(datasetFilesDir(projectId, id)),
    }))

    // When deduplicating by sha256, prefer a reviewed copy (and more boxes) so annotations are kept.
    type Candidate = {
      file: ManagedDatasetFile
      sourceDatasetId: string
      srcAbs: string
    }
    const allCandidates: Candidate[] = []
    for (const src of sources) {
      for (const file of src.files) {
        const srcAbs = path.join(src.root, ...file.relPath.split('/'))
        if (!existsSync(srcAbs)) throw new ImageRequestError(404, `Missing file on disk: ${file.relPath}`)
        allCandidates.push({ file, sourceDatasetId: src.dataset.id, srcAbs })
      }
    }

    const chosen: Candidate[] = []
    let skippedDuplicates = 0
    if (parsed.data.skipDuplicates) {
      const bestBySha = new Map<string, Candidate>()
      for (const cand of allCandidates) {
        const existing = bestBySha.get(cand.file.sha256)
        if (!existing) {
          bestBySha.set(cand.file.sha256, cand)
        } else {
          skippedDuplicates++
          const candScore = (cand.file.reviewed ? 1_000_000 : 0) + cand.file.boxCount
          const existScore = (existing.file.reviewed ? 1_000_000 : 0) + existing.file.boxCount
          if (candScore > existScore) bestBySha.set(cand.file.sha256, cand)
        }
      }
      chosen.push(...bestBySha.values())
    } else {
      chosen.push(...allCandidates)
    }

    const newDatasetId = randomUUID()
    const dstFilesDir = datasetFilesDir(projectId, newDatasetId)
    mkdirSync(dstFilesDir, { recursive: true })
    const dstRoot = realpathSync(dstFilesDir)
    const usedLower = new Set<string>()

    const items: {
      relPath: string
      kind: 'image' | 'other'
      size: number
      sha256: string
      sourceDatasetId: string
      sourceRelPath: string
      srcAbs: string
      dstAbs: string
    }[] = []

    for (const cand of chosen) {
      const relPath = disambiguateRelPath(cand.file.relPath, usedLower)
      items.push({
        relPath,
        kind: cand.file.kind,
        size: cand.file.size,
        sha256: cand.file.sha256,
        sourceDatasetId: cand.sourceDatasetId,
        sourceRelPath: cand.file.relPath,
        srcAbs: cand.srcAbs,
        dstAbs: path.join(dstRoot, ...relPath.split('/')),
      })
    }

    try {
      for (const item of items) {
        mkdirSync(path.dirname(item.dstAbs), { recursive: true })
        copyFileSync(item.srcAbs, item.dstAbs)
      }
      const dataset = repo.commitMergedDataset(projectId, {
        id: newDatasetId,
        name: parsed.data.name,
        sourceKind: 'local',
        sourceRef: sources.map((s) => s.dataset.name).join(' + ').slice(0, 120),
        sourceVersion: null,
        license: null,
        sourceUrl: null,
        fingerprint: createHash('sha256').digest('hex'),
        fileCount: items.length,
        imageCount: items.filter((i) => i.kind === 'image').length,
        totalBytes: items.reduce((sum, i) => sum + i.size, 0),
      }, items)
      writeIndexFromFiles(projectId, newDatasetId, repo.datasetFiles(projectId, newDatasetId))
      return { dataset, mergedFiles: items.length, skippedDuplicates }
    } catch (error) {
      rmSync(datasetDir(projectId, newDatasetId), { recursive: true, force: true })
      throw error
    }
  }

  return {
    listDatasets: (projectId: string): ManagedDataset[] => db().datasets(projectId),
    listFiles: (projectId: string, datasetId: string) => db().datasetFiles(projectId, datasetId),
    listJobs: (projectId: string): ImportJob[] => db().importJobs(projectId),
    datasetFilesDir,
    workspaceFreeBytes,
    scanLocalFolder,
    startLocal,
    startKaggle,
    migrateLinked,
    startDerived,
    renameDataset,
    renameDatasetFile,
    getDatasetFilePath,
    deleteDatasetFiles,
    batchRenameDatasetFiles,
    transferDatasetFiles,
    mergeDatasets,
    cancel,
    retry,
    removeDataset,
    previewYoloLabels,
    applyYoloLabels,
    reconcile,
    busy,
    kaggle,
    close,
  }
}

export type DatasetImportsService = ReturnType<typeof datasetImports>

import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parseManagedDatasetId } from '@scope/shared/managedDataSchema'
import { findOpDefinition, toPipeline } from '@scope/shared/preprocessSteps'
import {
  deliveryExportRequest, deliveryPreviewRequest,
  type DeliveryExportRequest, type DeliveryPreview, type DeliveryResult,
} from '@scope/shared/deliverySchema'
import type { DatasetProgress } from '@scope/shared/datasetSchema'
import { removingStaging } from './ExportJobs.ts'
import { ImageRequestError, runImageModule } from './ProjectImages.ts'
import { defaultRunner, type Runner } from './process.ts'
import type { ProjectRepository } from './ProjectRepository.ts'

type Folder = { root: string; path: string; recursive?: boolean }
type Snapshot = ReturnType<ProjectRepository['dataset']>

export interface StoredZip {
  filePath: string
  downloadName: string
  projectId: string
  createdAt: number
}

const HOUR = 60 * 60_000
const MAX_ZIPS = 10

// Previews and writes named image/label delivery folders and streamed ZIP downloads (Plan 18.3).
export function deliveryExport(projectRoot: string, run: Runner = defaultRunner) {
  let zipDir: string | undefined
  const zips = new Map<string, StoredZip>()

  function ensureZipDir() {
    if (!zipDir) zipDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'scope-delivery-zip-')))
    return zipDir
  }

  function registerZip(entry: StoredZip): string {
    while (zips.size >= MAX_ZIPS) {
      const oldestKey = zips.keys().next().value!
      const oldest = zips.get(oldestKey)
      zips.delete(oldestKey)
      if (oldest) rmSync(oldest.filePath, { force: true })
    }
    const id = randomUUID()
    zips.set(id, entry)
    return id
  }

  function items({ images, classes }: Snapshot) {
    const ids = new Map(classes.map((entry, index) => [entry.id, index]))
    const good: object[] = []
    const invalid: { source: number; name: string }[] = []
    for (const image of images) {
      const valid = image.boxes.every((box) => ids.has(box.classId) && box.width > 0 && box.height > 0 &&
        box.x >= 0 && box.y >= 0 && box.x + box.width <= 1.000000001 && box.y + box.height <= 1.000000001)
      if (!valid) invalid.push({ source: image.source, name: image.name })
      else {
        good.push({
          source: image.source, name: image.name, fingerprint: image.fingerprint, revision: image.revision,
          boxes: image.boxes.map((box) => [ids.get(box.classId), box.x, box.y, box.width, box.height]),
        })
      }
    }
    return { good, invalid }
  }

  function resolve(
    db: ProjectRepository,
    request: { project: string; sources: { directory: string; grant: string }[] },
    grant: (id: string) => Folder | undefined,
  ) {
    const folders = request.sources.map((source) => {
      const folder = grant(source.grant)
      if (!folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      return { directoryId: source.directory, ...folder }
    })
    const snapshot = db.dataset(request.project, folders.map(({ directoryId, path: dirPath }) => ({ directoryId, directoryPath: dirPath })))
    return {
      roots: folders.map((folder) => folder.root),
      recursive: folders.map((folder) => Boolean(folder.recursive)),
      sourceIds: folders.map((folder) => folder.directoryId),
      snapshot,
    }
  }

  async function preview(
    db: ProjectRepository,
    input: unknown,
    grant: (id: string) => Folder | undefined,
    signal?: AbortSignal,
  ): Promise<DeliveryPreview> {
    const parsed = deliveryPreviewRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Check the output folders and naming settings.')
    const request = parsed.data
    const { roots, recursive, sourceIds, snapshot } = resolve(db, request, grant)
    const recipe = request.recipe && db.recipes(request.project).find((entry) => entry.id === request.recipe!.id)
    if (request.recipe && recipe?.revision !== request.recipe.revision) {
      throw new ImageRequestError(409, 'This recipe changed or was deleted. Choose it again.')
    }
    const { good, invalid } = items(snapshot)
    const reply = await runImageModule(projectRoot, run, ['dataset_export', 'delivery-preview'], {
      timeout: HOUR, maxBuffer: 29 * 1024 * 1024, signal,
      input: JSON.stringify({
        sources: roots,
        recursive,
        sourceIds,
        content: request.content,
        items: good,
        invalid,
        classes: snapshot.classes.map(({ id, name, color }) => ({ id, name, color })),
        steps: recipe ? toPipeline(recipe.steps) : [],
        folderName: request.folderName,
        layout: request.layout,
        pattern: request.pattern,
        startIndex: request.startIndex,
        padding: request.padding,
        skipProblems: request.skipProblems,
      }),
    }) as DeliveryPreview | undefined
    if (!reply || !Array.isArray(reply.items)) {
      throw new ImageRequestError(502, 'The local image service returned an invalid delivery preview.')
    }
    return reply
  }

  function prepare(
    db: ProjectRepository,
    input: unknown,
    grant: (id: string) => Folder | undefined,
    saveGrant: (id: string) => Folder | undefined = grant,
    workspaceRoot?: string,
  ) {
    const parsed = deliveryExportRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Check the output settings and preview again.')
    const request: DeliveryExportRequest = parsed.data
    const { roots, recursive, sourceIds, snapshot } = resolve(db, request, grant)
    const targetKind = request.target.kind
    let destinationRoot: string | undefined
    if (targetKind === 'project') {
      if (!workspaceRoot) throw new ImageRequestError(400, 'In-project storage is unavailable.')
      const dir = path.join(workspaceRoot, 'projects', request.project, 'processed')
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      destinationRoot = realpathSync(dir)
    } else if (targetKind === 'folder') {
      destinationRoot = saveGrant(request.target.grant)?.root
    } else {
      destinationRoot = ensureZipDir()
    }
    if (!destinationRoot) throw new ImageRequestError(403, 'Confirm the destination folder again.')

    const recipe = request.recipe && db.recipes(request.project).find((entry) => entry.id === request.recipe!.id)
    if (request.recipe && recipe?.revision !== request.recipe.revision) {
      throw new ImageRequestError(409, 'This recipe changed or was deleted. Choose it again.')
    }
    if (recipe) {
      const managed = db.datasets(request.project)
      for (const src of request.sources) {
        const dsId = parseManagedDatasetId(src.directory)
        const ds = dsId ? managed.find((entry) => entry.id === dsId) : undefined
        if (ds?.recipeId === recipe.id && ds.recipeRevision === recipe.revision) {
          throw new ImageRequestError(409, `"${ds.name}" already has recipe "${recipe.name}" (v${recipe.revision}) applied. Choose None for preprocessing to avoid applying it twice.`)
        }
      }
    }
    const { good, invalid } = items(snapshot)
    if (request.content !== 'images' && invalid.length && !request.skipProblems) {
      throw new ImageRequestError(422, `Fix the labels of ${invalid[0].name} first, or choose to skip images with problems.`)
    }

    return async (onProgress?: (progress: DatasetProgress) => void, signal?: AbortSignal): Promise<DeliveryResult> => {
      const reply = await removingStaging(destinationRoot!, '.scope-delivery-', signal, () =>
        runImageModule(projectRoot, run, ['dataset_export', 'delivery-export'], {
          timeout: 12 * HOUR, maxBuffer: 29 * 1024 * 1024, signal,
          input: JSON.stringify({
            sources: roots,
            recursive,
            sourceIds,
            destination: destinationRoot,
            targetKind: targetKind === 'zip' ? 'zip' : 'folder',
            content: request.content,
            items: good,
            project: snapshot.project,
            classes: snapshot.classes.map(({ id, name }) => ({ id, name })),
            annotationRevision: snapshot.revision,
            recipe: recipe ? { id: recipe.id, name: recipe.name, revision: recipe.revision, steps: toPipeline(recipe.steps) } : null,
            steps: recipe ? toPipeline(recipe.steps) : [],
            folderName: request.folderName,
            layout: request.layout,
            pattern: request.pattern,
            startIndex: request.startIndex,
            padding: request.padding,
            skipProblems: request.skipProblems,
            confirmedAffectedReview: request.confirmedAffectedReview,
            expectedItems: request.expectedItems,
          }),
          onErrorLine: (line) => {
            let progress: DatasetProgress
            try { progress = JSON.parse(line) } catch { return }
            if (Number.isSafeInteger(progress?.done) && Number.isSafeInteger(progress.total)) onProgress?.(progress)
          },
        }, (failure) => {
          const step = typeof failure.step === 'number' ? recipe?.steps.filter((entry) => entry.enabled)[failure.step] : undefined
          return step ? `${failure.message} (step ${recipe!.steps.indexOf(step) + 1} of the recipe, ${findOpDefinition(step.op)?.label})` : undefined
        }),
      ) as (DeliveryResult & { zipFile?: string }) | undefined

      if (typeof reply?.name !== 'string' || typeof reply.imageCount !== 'number') {
        throw new ImageRequestError(502, 'The local image service returned an invalid delivery reply.')
      }

      if (reply.target === 'zip' && typeof reply.zipFile === 'string') {
        const filePath = path.join(destinationRoot!, path.basename(reply.zipFile))
        const downloadName = reply.downloadName || `${reply.name}.zip`
        const zipId = registerZip({ filePath, downloadName, projectId: request.project, createdAt: Date.now() })
        const { zipFile: _zf, ...rest } = reply
        return { ...rest, zipId, downloadName }
      }
      return { ...reply, target: targetKind }
    }
  }

  function getZip(zipId: string): StoredZip | undefined {
    return zips.get(zipId)
  }

  function cleanup() {
    zips.clear()
    if (zipDir) {
      rmSync(zipDir, { recursive: true, force: true })
      zipDir = undefined
    }
  }

  return { preview, prepare, getZip, cleanup }
}

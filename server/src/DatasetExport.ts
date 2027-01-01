import { mkdirSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { findOpDefinition, toPipeline } from '@scope/shared/preprocessSteps'
import { parseManagedDatasetId } from '@scope/shared/managedDataSchema'
import {
  datasetCheckRequest, datasetExportRequest,
  type DatasetCheck, type DatasetExportRequest, type DatasetProblem, type DatasetProgress, type DatasetReply, type DatasetResult,
} from '@scope/shared/datasetSchema'
import { removingStaging } from './ExportJobs.ts'
import { ImageRequestError, runImageModule } from './ProjectImages.ts'
import { defaultRunner, type Runner } from './process.ts'
import type { ProjectRepository } from './ProjectRepository.ts'

type Folder = { root: string; path: string; recursive?: boolean }
type Snapshot = ReturnType<ProjectRepository['dataset']>

const HOUR = 60 * 60_000
const MAX_LISTED = 100

// Checks and writes a dataset from a project's reviewed images, with the dataset_export Python module.
// Folders come from grants, so only ones confirmed in the system picker are read or written. The folder to
// save to has a grant of its own kind, given for saving, which `saveGrant` looks up.
export function datasetExport(projectRoot: string, run: Runner = defaultRunner) {
  // Labels whose class or position is wrong never reach a dataset.
  function items({ images, classes }: Snapshot) {
    const ids = new Map(classes.map((entry, index) => [entry.id, index]))
    const good: { image: Snapshot['images'][number]; item: object }[] = []
    const invalid: Snapshot['images'] = []
    for (const image of images) {
      const valid = image.boxes.every((box) => ids.has(box.classId) && box.width > 0 && box.height > 0 &&
        box.x >= 0 && box.y >= 0 && box.x + box.width <= 1.000000001 && box.y + box.height <= 1.000000001)
      if (!valid) invalid.push(image)
      else good.push({ image, item: {
        source: image.source, name: image.name, fingerprint: image.fingerprint, revision: image.revision,
        boxes: image.boxes.map((box) => [ids.get(box.classId), box.x, box.y, box.width, box.height]),
      } })
    }
    return { good, invalid }
  }

  function resolve(db: ProjectRepository, request: { project: string; sources: { directory: string; grant: string }[] }, grant: (id: string) => Folder | undefined) {
    const folders = request.sources.map((source) => {
      const folder = grant(source.grant)
      if (!folder) throw new ImageRequestError(403, 'Confirm folder access again.')
      return { directoryId: source.directory, ...folder }
    })
    const snapshot = db.dataset(request.project, folders.map(({ directoryId, path }) => ({ directoryId, directoryPath: path })))
    return { roots: folders.map((folder) => folder.root), recursive: folders.map((folder) => Boolean(folder.recursive)), snapshot }
  }

  async function check(db: ProjectRepository, input: unknown, grant: (id: string) => Folder | undefined, signal?: AbortSignal): Promise<DatasetCheck> {
    const parsed = datasetCheckRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Choose the folders to export.')
    const { roots, recursive, snapshot } = resolve(db, parsed.data, grant)
    const { good, invalid } = items(snapshot)
    const reply = await runImageModule(projectRoot, run, ['dataset_export', 'check'], {
      timeout: HOUR, maxBuffer: 29 * 1024 * 1024, signal,
      input: JSON.stringify({ sources: roots, recursive, items: good.map((entry) => entry.item) }),
    }) as { states?: unknown; unreviewed?: unknown } | undefined
    const states = reply?.states
    if (!Array.isArray(states) || states.length !== good.length || !Number.isSafeInteger(reply?.unreviewed)) {
      throw new ImageRequestError(502, 'The local image service returned an invalid reply.')
    }

    const ready = good.filter((_, index) => states[index] === 'ok').map((entry) => entry.image)
    const problem = (image: Snapshot['images'][number], reason: DatasetProblem) =>
      ({ directory: parsed.data.sources[image.source].directory, name: image.name, reason })
    const problems = [
      ...invalid.map((image) => problem(image, 'invalid')),
      ...good.flatMap(({ image }, index) => states[index] === 'ok' ? [] : [problem(image, states[index])]),
    ]
    return {
      labeled: ready.filter((image) => image.boxes.length).length,
      empty: ready.filter((image) => !image.boxes.length).length,
      // Images with invalid labels were reviewed, so Python's count of the rest includes them by mistake.
      unreviewed: Math.max(0, Number(reply!.unreviewed) - invalid.length),
      problemCount: problems.length,
      problems: problems.slice(0, MAX_LISTED),
      classes: snapshot.classes.map((entry) => {
        const counts = ready.map((image) => image.boxes.filter((box) => box.classId === entry.id).length)
        return { ...entry, images: counts.filter(Boolean).length, boxes: counts.reduce((sum, count) => sum + count, 0) }
      }),
    }
  }

  // Checks everything that can be checked without reading images, and gives back the job to run.
  function prepare(
    db: ProjectRepository, input: unknown, grant: (id: string) => Folder | undefined,
    // The server passes its save grants here; a script that owns its folders can leave it out.
    saveGrant: (id: string) => Folder | undefined = grant,
    workspaceRoot?: string,
  ) {
    const parsed = datasetExportRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Check the export settings. The split must add up to 100.')
    const request: DatasetExportRequest = parsed.data
    const { roots, recursive, snapshot } = resolve(db, request, grant)
    let destination: Folder | undefined
    if ('inProject' in request.destination) {
      if (!workspaceRoot) throw new ImageRequestError(400, 'In-project storage is unavailable.')
      const dir = path.join(workspaceRoot, 'projects', request.project, 'exports')
      mkdirSync(dir, { recursive: true, mode: 0o700 })
      const real = realpathSync(dir)
      destination = { root: real, path: real }
    } else {
      destination = saveGrant(request.destination.grant)
    }
    if (!destination) throw new ImageRequestError(403, 'Confirm the export folder again.')
    const { good, invalid } = items(snapshot)
    if (invalid.length && !request.skipProblems) {
      throw new ImageRequestError(422, `Fix the labels of ${invalid[0].name} first, or choose to leave out images with problems.`)
    }
    if (!good.some(({ image }) => image.boxes.length)) throw new ImageRequestError(422, 'Draw and save at least one box before exporting.')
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
          throw new ImageRequestError(409, `"${ds.name}" already has recipe "${recipe.name}" (v${recipe.revision}) applied. Set Preprocessing to None to avoid applying it twice.`)
        }
      }
    }

    return async (onProgress?: (progress: DatasetProgress) => void, signal?: AbortSignal): Promise<DatasetReply> => {
      const reply = await removingStaging(destination.root, '.scope-export-', signal, () => runImageModule(projectRoot, run, ['dataset_export', 'export'], {
        timeout: 12 * HOUR, maxBuffer: 29 * 1024 * 1024, signal,
        input: JSON.stringify({
          sources: roots, recursive, destination: destination.root, items: good.map((entry) => entry.item),
          project: snapshot.project, classes: snapshot.classes.map(({ id, name }) => ({ id, name })),
          annotationRevision: snapshot.revision, recipe: recipe || null, steps: recipe ? toPipeline(recipe.steps) : [],
          split: request.split, seed: request.seed, keepFrames: request.keepFrames, skipProblems: request.skipProblems,
          format: request.format,
        }),
        onErrorLine: (line) => {
          let progress: DatasetProgress
          try { progress = JSON.parse(line) } catch { return } // a library's warning
          if (Number.isSafeInteger(progress?.done) && Number.isSafeInteger(progress.total)) onProgress?.(progress)
        },
      }, (failure) => {
        const step = typeof failure.step === 'number' ? recipe?.steps.filter((entry) => entry.enabled)[failure.step] : undefined
        return step ? `${failure.message} (step ${recipe!.steps.indexOf(step) + 1} of the recipe, ${findOpDefinition(step.op)?.label})` : undefined
      })) as Partial<DatasetResult> | undefined
      if (typeof reply?.name !== 'string' || typeof reply.path !== 'string' || !reply.counts) {
        throw new ImageRequestError(502, 'The local image service returned an invalid reply.')
      }
      const result: DatasetResult = {
        ...reply as DatasetResult, format: request.format, leftOut: Number(reply.leftOut) + invalid.length, classes: snapshot.classes.map((entry) => entry.name),
      }
      try {
        db.recordExport(request.project, {
          ...result, split: request.split, seed: request.seed, recipe: recipe ? { name: recipe.name, revision: recipe.revision } : null,
        })
        return { ...result, listed: true }
      } catch (error) {
        // The dataset itself is complete, so this is not a failed export.
        console.error('The export could not be recorded', error)
        return { ...result, listed: false }
      }
    }
  }

  return { check, prepare }
}

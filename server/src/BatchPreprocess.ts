import { findOpDefinition, parseSteps, toPipeline } from '@scope/shared/preprocessSteps'
import { folderRunRequest, type FolderRunProgress, type FolderRunResult } from '@scope/shared/batchSchema'
import { removingStaging } from './ExportJobs.ts'
import { ImageRequestError, runImageModule } from './ProjectImages.ts'
import { defaultRunner, type Runner } from './process.ts'

type Folder = { root: string; path: string }

const HOUR = 60 * 60_000

// Runs preprocessing steps on every image of a folder, with vision/project_batch.py, into a new folder.
// Both folders come from grants, so only ones confirmed in the system picker are read or written.
export function batchPreprocess(projectRoot: string, run: Runner = defaultRunner) {
  // Checks everything that can be checked without reading images, and gives back the job to run.
  function prepare(
    input: unknown,
    grant: (id: string) => Folder | undefined,
    // The folder to save to has a grant of its own kind, given for saving.
    saveGrant: (id: string) => Folder | undefined,
    // Checks the project and gives its name, which the output's manifest records.
    // biome-ignore lint/suspicious/noConfusingVoidType: a check that gives no name is allowed.
    checkProject: (projectId: string) => string | void,
  ) {
    const parsed = folderRunRequest.safeParse(input)
    if (!parsed.success) throw new ImageRequestError(400, 'Choose the folders and add at least one step.')
    const request = parsed.data
    const steps = parseSteps(request.steps)
    if (!steps) throw new ImageRequestError(400, 'A step has a setting that is not allowed.')
    if (!steps.some((step) => step.enabled)) throw new ImageRequestError(422, 'Turn on at least one step.')
    const source = grant(request.source.grant)
    if (!source) throw new ImageRequestError(403, 'Confirm folder access again.')
    const destination = saveGrant(request.destination.grant)
    if (!destination) throw new ImageRequestError(403, 'Confirm the folder to save to again.')
    const name = checkProject(request.project)

    return async (onProgress?: (progress: FolderRunProgress) => void, signal?: AbortSignal): Promise<FolderRunResult> => {
      const reply = await removingStaging(destination.root, '.scope-batch-', signal, () => runImageModule(projectRoot, run, ['vision.project_batch'], {
        timeout: 12 * HOUR, maxBuffer: 29 * 1024 * 1024, signal,
        input: JSON.stringify({ source: source.root, destination: destination.root, steps: toPipeline(steps), name: name || request.project }),
        onErrorLine: (line) => {
          let progress: any // checked below
          try { progress = JSON.parse(line) } catch { return } // a library's warning
          if (Number.isSafeInteger(progress?.done) && Number.isSafeInteger(progress.total)) {
            onProgress?.({ done: progress.done, total: progress.total })
          }
        },
      }, (failure) => {
        // Python counts only the enabled steps.
        const step = typeof failure.step === 'number' ? steps.filter((entry) => entry.enabled)[failure.step] : undefined
        return step ? `${failure.message} (step ${steps.indexOf(step) + 1}, ${findOpDefinition(step.op)?.label})` : undefined
      })) as Partial<FolderRunResult> | undefined
      if (typeof reply?.name !== 'string' || typeof reply.path !== 'string' || !Number.isSafeInteger(reply.written) ||
        !Array.isArray(reply.failed) || !reply.failed.every((entry) => typeof entry?.name === 'string' && typeof entry.reason === 'string')) {
        throw new ImageRequestError(502, 'The local image service returned an invalid reply.')
      }
      return { name: reply.name, path: reply.path, written: reply.written!, failed: reply.failed }
    }
  }

  return { prepare }
}

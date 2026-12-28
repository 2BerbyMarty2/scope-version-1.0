import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { predictionRequest, predictionSchema, type Prediction } from '../../client/src/data/predictionSchema.ts'
import { ImageRequestError, runImageModule } from './ProjectImages.ts'
import { defaultRunner, type Runner } from './process.ts'

// Tries one model on one project image through `python -m vision.project_predict`. Loading a .pt file
// can run code, so the request only names a model: the weights path is worked out here, and only ever
// leads into the project's models folder.
export function modelInference(projectRoot: string, run: Runner = defaultRunner) {
  const modelsDir = path.join(projectRoot, 'models')

  return async (root: string, name: string, fingerprint: string, input: unknown, signal?: AbortSignal): Promise<Prediction> => {
    const request = predictionRequest.safeParse(input)
    if (!request.success) throw new ImageRequestError(400, 'Choose a model to try.')
    const { modelId } = request.data

    const weights = await findWeights(modelsDir, modelId)
    const type = await modelType(projectRoot, modelId)
    if (type !== 'detection') {
      throw new ImageRequestError(422, type === undefined
        ? 'The details of this model could not be read.'
        : 'Only object detection models can be tried so far.')
    }

    const reply = await runImageModule(projectRoot, run, ['vision.project_predict', root, name, fingerprint, modelId, weights], {
      timeout: 120_000, maxBuffer: 1024 * 1024, signal,
    })
    const prediction = predictionSchema.safeParse(reply)
    if (!prediction.success || prediction.data.modelId !== modelId ||
      prediction.data.boxes.some((box) => box.classIndex >= prediction.data.classes.length)) {
      throw new ImageRequestError(502, 'The local image service returned an invalid reply.')
    }
    return prediction.data
  }
}

// The real path of the model's weights: the first .pt file by name in models/<modelId>/.
export async function findWeights(modelsDir: string, modelId: string): Promise<string> {
  // Compared with the listing, so a disk that ignores case doesn't accept another spelling of the id.
  const folders = await readdir(modelsDir).catch((): string[] => [])
  const folder = path.join(modelsDir, modelId)
  if (!folders.includes(modelId) || !(await stat(folder).catch(() => undefined))?.isDirectory()) {
    throw new ImageRequestError(404, 'This model is not in the models folder.')
  }
  const missing = () => new ImageRequestError(409, 'The weights for this model are missing. Put its .pt file in the model\'s folder.')
  const files = await readdir(folder).catch((): string[] => [])
  // Hidden files include the "._name.pt" notes macOS leaves on some disks.
  const file = files.filter((entry) => !entry.startsWith('.') && entry.toLowerCase().endsWith('.pt')).sort()[0]
  if (!file) throw missing()

  const real = await realpath(path.join(folder, file)).catch(() => { throw missing() })
  const inside = path.relative(await realpath(modelsDir), real)
  if (inside === '..' || inside.startsWith(`..${path.sep}`) || path.isAbsolute(inside)) {
    throw new ImageRequestError(403, 'The weights for this model lead outside the models folder.')
  }
  if (!(await stat(real)).isFile()) throw missing()
  return real
}

// The model's own model.json wins over the catalog. Undefined when neither says.
export async function modelType(projectRoot: string, modelId: string): Promise<string | undefined> {
  for (const file of [
    path.join(projectRoot, 'models', modelId, 'model.json'),
    path.join(projectRoot, 'model-info', `${modelId}.json`),
  ]) {
    try {
      const type = JSON.parse(await readFile(file, 'utf8'))?.type
      if (typeof type === 'string') return type
    } catch {
      // Not there or not JSON: try the next one.
    }
  }
}

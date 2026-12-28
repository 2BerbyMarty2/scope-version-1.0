import { modelInfoSchema, type Model, type ModelInfo, type ModelState, type ModelSupport } from '../types'
import { folders } from './modelFolders'

// Where the models come from:
//
//  - model-info/*.json is the catalog: one file for every model that can be
//    downloaded. It is bundled at build time.
//  - models/<id>/ holds one folder for each model that has been onboarded, as the
//    server lists them when the page loads. A
//    folder may also carry its own model.json, which is how a model that isn't
//    in the catalog (like your own fine-tuned one) describes itself; it wins
//    over the catalog entry.
//
// Onboarded is not the same as downloaded: a model with a folder still has to be
// downloaded. It only counts as downloaded once its folder holds a weights file.
//
// A file that doesn't validate is skipped and reported in the console, so one
// typo can't take the whole app down.
const catalogFiles = import.meta.glob('../../../model-info/*.json', { eager: true, import: 'default' })

const WEIGHT_EXTENSIONS = ['.pt', '.pth', '.onnx', '.safetensors', '.ckpt', '.weights']
const hasWeights = (files: { name: string }[]) =>
  files.some((f) => WEIGHT_EXTENSIONS.some((ext) => f.name.toLowerCase().endsWith(ext)))

function parse(source: string, json: unknown, expectedId?: string): ModelInfo | null {
  const result = modelInfoSchema.safeParse(json)
  if (!result.success) {
    const problems = result.error.issues.map((i) => `${i.path.join('.') || '(file)'}: ${i.message}`).join('; ')
    console.error(`${source}: skipped — ${problems}`)
    return null
  }
  if (expectedId !== undefined && result.data.id !== expectedId) {
    console.error(`${source}: skipped — its id "${result.data.id}" must match the folder name "${expectedId}"`)
    return null
  }
  return result.data
}

const byId = new Map<string, ModelInfo>()

for (const [path, json] of Object.entries(catalogFiles)) {
  const source = `model-info/${path.split('/').pop()}`
  const info = parse(source, json)
  if (!info) continue
  if (byId.has(info.id)) {
    console.error(`${source}: skipped — duplicate id "${info.id}"`)
    continue
  }
  byId.set(info.id, info)
}

// The ids in model-info/, taken before any folder's model.json replaces an entry.
export const catalogIds: ReadonlySet<string> = new Set(byId.keys())
// Folders that describe themselves with their own model.json.
export const ownInfoIds = new Set<string>()

const withFolder = new Set<string>()
const downloaded = new Set<string>()
for (const folder of folders) {
  const source = `models/${folder.id}/model.json`
  if (folder.error) console.error(`${source}: skipped — not valid JSON (${folder.error})`)
  const own = folder.info === null ? null : parse(source, folder.info, folder.id)
  if (own) {
    byId.set(folder.id, own)
    ownInfoIds.add(folder.id)
  }

  if (byId.has(folder.id)) {
    withFolder.add(folder.id)
    if (hasWeights(folder.files)) downloaded.add(folder.id)
  } else if (folder.info === null && !folder.error) {
    console.error(`models/${folder.id}/: skipped — it has no model.json and isn't in the model-info catalog`)
  }
}

// What is on disk. A transfer in progress is live state, kept in store/downloads.ts.
function stateFor(id: string): ModelState {
  return { status: downloaded.has(id) ? 'downloaded' : 'available' }
}

// A trained model without its own support block takes its base model's, so the two
// can't drift apart. The base may itself be trained, so this follows the chain and names
// the model whose status it really is.
function resolveSupport(info: ModelInfo, seen: string[] = []): { support: ModelSupport; inherited: boolean } | null {
  if (info.support) return { support: info.support, inherited: false }
  if (!info.basedOn || seen.includes(info.id)) return null
  const base = byId.get(info.basedOn)
  if (!base) return null
  const from = resolveSupport(base, [...seen, info.id])
  if (!from) return null
  return {
    support: from.inherited
      ? from.support
      : { status: from.support.status, reason: `Inherited from ${base.name}: ${from.support.reason}` },
    inherited: true,
  }
}

const built: Model[] = []
for (const info of byId.values()) {
  const resolved = resolveSupport(info)
  if (!resolved) {
    console.error(`${info.id}: skipped — it has no support block and the model it is based on ("${info.basedOn}") can't be found`)
    continue
  }
  const base = info.basedOn ? byId.get(info.basedOn) : undefined
  if (info.basedOn && !base) console.error(`${info.id}: basedOn "${info.basedOn}" isn't a known model, so there is no link to it`)
  built.push({
    ...info,
    support: resolved.support,
    supportInherited: resolved.inherited || undefined,
    base: base ? { id: base.id, name: base.name } : undefined,
    ...stateFor(info.id),
    hasFolder: withFolder.has(info.id),
  })
}

// Trained models come first, then the standard ones, each in their own order.
export const models: Model[] = built.sort((a, b) =>
  a.kind === b.kind ? a.order - b.order : a.kind === 'trained' ? -1 : 1,
)

import { constants } from 'node:fs'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
import path from 'node:path'
import type { ExportFormat, SavedExport } from '@scope/shared/datasetSchema'
import { manifestSchema } from '@scope/shared/manifestSchema'
import { ImageRequestError } from './ProjectImages.ts'

// Finds datasets this project exported, by their manifest.json, in a folder and its immediate
// subfolders. Only reads. The folder may hold anything, so every manifest is checked before use.

export type FoundExport = Omit<SavedExport, 'id' | 'present'>
// Oldest first. `skipped` counts folders that have a manifest.json which can't be used.
export type FoundExports = FoundExport[] & { skipped: number }

export const MAX_SUBFOLDERS = 1000
export const MAX_MANIFEST_BYTES = 32 * 1024 * 1024

const kind = (file: string) => lstat(file).catch(() => undefined)

// What a dataset of each format must hold besides its manifest, to be trained on or read elsewhere.
const LAYOUTS: Record<ExportFormat, { folders: string[]; files: string[] }> = {
  'yolo-detect': { folders: ['images', 'images/train', 'images/val', 'labels', 'labels/train', 'labels/val'], files: ['data.yaml'] },
  'coco-detect': {
    folders: ['images', 'images/train', 'images/val', 'annotations'],
    files: ['annotations/instances_train.json', 'annotations/instances_val.json'],
  },
  'voc-detect': {
    folders: ['JPEGImages', 'Annotations', 'ImageSets', 'ImageSets/Main'],
    files: ['ImageSets/Main/train.txt', 'ImageSets/Main/val.txt'],
  },
}

// The manifest's text, or nothing when it is too large or not a plain file.
async function readManifest(file: string): Promise<string | undefined> {
  // NOFOLLOW is missing on Windows; NONBLOCK keeps a pipe from hanging the read.
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > MAX_MANIFEST_BYTES) return undefined
    return await handle.readFile('utf8')
  } finally {
    await handle.close()
  }
}

// Nothing for a folder without a manifest.json, and 'bad' for one that can't be used.
// Symbolic links are refused, so nothing outside the folder is read or later trained on.
async function inspect(folder: string, projectId: string): Promise<FoundExport | 'bad' | undefined> {
  const manifestFile = path.join(folder, 'manifest.json')
  const info = await kind(manifestFile)
  if (!info) return undefined
  if (!info.isFile()) return 'bad'
  try {
    const text = await readManifest(manifestFile)
    const parsed = text === undefined ? undefined : manifestSchema.safeParse(JSON.parse(text))
    if (!parsed?.success || parsed.data.project.id !== projectId) return 'bad'
    const manifest = parsed.data
    const format = manifest.format ?? 'yolo-detect'
    // Folders first, parents before children, so a linked folder is refused before anything inside it.
    for (const needed of LAYOUTS[format].folders) {
      if (!(await kind(path.join(folder, needed)))?.isDirectory()) return 'bad'
    }
    for (const needed of LAYOUTS[format].files) {
      if (!(await kind(path.join(folder, needed)))?.isFile()) return 'bad'
    }
    const total = (key: 'cutBoxes' | 'droppedBoxes') => manifest.images.reduce((sum, image) => sum + image[key], 0)
    return {
      // The folder's name now, which may not be the one it was saved under.
      name: path.basename(folder),
      path: folder,
      format,
      counts: manifest.counts,
      classes: manifest.classes.map((entry) => entry.name),
      leftOut: manifest.leftOut.length,
      cutBoxes: total('cutBoxes'),
      droppedBoxes: total('droppedBoxes'),
      createdAt: new Date(manifest.createdAt).toISOString(),
      split: manifest.split,
      seed: manifest.seed,
      recipe: manifest.recipe && { name: manifest.recipe.name, revision: manifest.recipe.revision },
    }
  } catch {
    return 'bad'
  }
}

// `root` must be a folder confirmed in the system picker, as its real path.
export async function findExports(root: string, projectId: string): Promise<FoundExports> {
  if (await realpath(root).catch(() => undefined) !== root) {
    throw new ImageRequestError(404, 'This folder is no longer available. Choose it again.')
  }
  const entries = await readdir(root, { withFileTypes: true }).catch(() => {
    throw new ImageRequestError(422, 'This folder could not be read.')
  })
  // A link to a folder isn't a directory here, so it is never entered. Hidden folders are unfinished exports.
  const subfolders = entries.filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name).sort().slice(0, MAX_SUBFOLDERS)

  const found: FoundExport[] = []
  let skipped = 0
  // One at a time, so only one manifest is in memory.
  for (const folder of [root, ...subfolders.map((name) => path.join(root, name))]) {
    const result = await inspect(folder, projectId)
    if (result === 'bad') skipped++
    else if (result) found.push(result)
  }
  found.sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return Object.assign(found, { skipped })
}

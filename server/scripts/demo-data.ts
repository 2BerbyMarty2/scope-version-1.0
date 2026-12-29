import { execFileSync } from 'node:child_process'
import { constants, cpSync, existsSync, mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { ImageSource } from '@scope/shared/annotationSchema'
import { loadConfig } from '../src/config.ts'
import { datasetExport } from '../src/DatasetExport.ts'
import { pythonCandidates } from '../src/process.ts'
import { projectImages } from '../src/ProjectImages.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { openWorkspace } from '../src/Workspace.ts'

// Demo data for development: a root of its own (SCOPE_ROOT) with a database, pictures, labels and an
// exported dataset that can be trained on. The real database and models/ are only read, never changed:
// models are copied, and only code and the catalog are linked. `corepack pnpm demo` in client/ runs it.

const REPOSITORY = path.join(import.meta.dirname, '..', '..')
export const DEMO_ROOT = path.join(REPOSITORY, 'data', '.scope', 'demo')

const LINKED = ['.venv', 'model-info', 'vision', 'file_manager', 'dataset_export', 'computer_diagnostics']
const CLASSES = [
  { id: 'circle', name: 'circle', color: '#e66767' },
  { id: 'square', name: 'square', color: '#3987e5' },
  { id: 'triangle', name: 'triangle', color: '#c98500' },
]
const PICTURES = 75
// The rest stay unreviewed, so there is something left to label.
const LABELED = 60

interface Picture { name: string; boxes: { class: string; x: number; y: number; width: number; height: number }[] }

// Makes the demo root unless a finished one is there. Returns whether it made one.
export async function createDemo(target = DEMO_ROOT, { reset = false } = {}): Promise<boolean> {
  // Written last, so a demo that was interrupted half way is made again.
  const marker = path.join(target, 'demo.json')
  if (existsSync(marker) && !reset) return false
  if (existsSync(target) && !existsSync(marker) && !existsSync(path.join(target, 'demo-unfinished'))) {
    throw new Error(`${target} is not a demo folder, so it was left alone.`)
  }
  const python = pythonCandidates(REPOSITORY, process.platform)[0].file
  if (!existsSync(python)) throw new Error('The demo needs the Python environment in .venv. See docs/DEVELOPMENT.md.')

  rmSync(target, { recursive: true, force: true }) // removes the links, not what they lead to
  mkdirSync(target, { recursive: true })
  writeFileSync(path.join(target, 'demo-unfinished'), '')
  const root = realpathSync(target)
  for (const name of LINKED) symlinkSync(realpathSync(path.join(REPOSITORY, name)), path.join(root, name), 'junction')
  cpSync(path.join(REPOSITORY, 'models'), path.join(root, 'models'), {
    recursive: true, mode: constants.COPYFILE_FICLONE, filter: (file) => !path.basename(file).startsWith('.'),
  })

  const folder = (name: string) => {
    const made = path.join(root, 'files', name)
    mkdirSync(made, { recursive: true })
    return made
  }
  const photos = folder('shapes')
  const datasets = folder('datasets')
  const unlabeled = folder('unlabeled')
  const draw = (to: string, count: number, seed: number): Picture[] => JSON.parse(execFileSync(
    python, [path.join(import.meta.dirname, 'demo_images.py'), to, String(count), String(seed)], { encoding: 'utf8' }))

  const config = loadConfig({ SCOPE_ROOT: root })
  const opened = openWorkspace(config)
  if (opened.state !== 'ready') throw new Error(opened.message)
  const db = new ProjectRepository(config.database, { create: false })
  try {
    const project = db.create({
      name: 'Demo shapes', description: 'Generated pictures with exact labels, for trying out training.', tags: ['demo'],
      modelIds: ['yolo11n'], defaultImageDirectoryId: 'demo-photos',
      directories: [{ id: 'demo-photos', path: photos, access: 'read' }, { id: 'demo-datasets', path: datasets, access: 'write' }],
    })
    const place = { projectId: project.id, directoryId: 'demo-photos', directoryPath: photos }
    db.rememberFolder(place, photos)
    const read = projectImages(root)
    let revision = 0
    for (const { name, boxes } of draw(photos, PICTURES, 1).slice(0, LABELED)) {
      const { fingerprint, ...source } = await read('inspect', photos, name) as ImageSource
      revision = db.saveAnnotations({ ...place, name }, { fingerprint, ...source }, {
        revision, fingerprint, classes: CLASSES,
        boxes: boxes.map(({ class: classId, ...box }, index) => ({ id: `box-${index + 1}`, classId, ...box })),
      }).revision
    }

    const folders: Record<string, { root: string; path: string }> = {
      photos: { root: photos, path: photos }, datasets: { root: datasets, path: datasets },
    }
    await datasetExport(root).prepare(db, {
      project: project.id, sources: [{ directory: 'demo-photos', grant: 'photos' }],
      destination: { directory: 'demo-datasets', grant: 'datasets' },
      split: { train: 70, val: 20, test: 10 }, seed: 0, keepFrames: false, skipProblems: false, recipe: null,
    }, (id) => folders[id])()

    draw(unlabeled, 12, 2)
    const second = db.create({
      name: 'Demo unlabeled', description: 'Pictures without labels or a dataset, so it can\'t be trained yet.', tags: ['demo'],
      modelIds: [], defaultImageDirectoryId: 'demo-unlabeled',
      directories: [{ id: 'demo-unlabeled', path: unlabeled, access: 'read' }],
    })
    db.rememberFolder({ projectId: second.id, directoryId: 'demo-unlabeled', directoryPath: unlabeled }, unlabeled)
  } finally {
    db.close()
  }
  writeFileSync(marker, JSON.stringify({ createdAt: new Date().toISOString() }) + '\n')
  rmSync(path.join(root, 'demo-unfinished'))
  return true
}

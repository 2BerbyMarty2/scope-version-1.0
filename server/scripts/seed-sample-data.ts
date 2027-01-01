import { execFileSync } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import type { ImageSource } from '@scope/shared/annotationSchema'
import { managedDirectoryId, managedDirectoryPath } from '@scope/shared/managedDataSchema'
import { toPipeline, type PipelineStep } from '@scope/shared/preprocessSteps'
import { presetWorkflow } from '@scope/shared/workflowSchema'
import { loadConfig } from '../src/config.ts'
import { datasetExport } from '../src/DatasetExport.ts'
import { pythonCandidates } from '../src/process.ts'
import { projectImages } from '../src/ProjectImages.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { openWorkspace } from '../src/Workspace.ts'

// Populates the active S.C.O.P.E. workspace with realistic sample projects, managed datasets,
// bounding boxes, saved preprocessing recipes, a derived dataset, a saved graph, and a ready YOLO export.
//
// Usage: corepack pnpm seed:samples

const REPOSITORY = path.join(import.meta.dirname, '..', '..')
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.tif', '.tiff'])

interface GeneratedPicture {
  relPath: string
  boxes: { class: string; x: number; y: number; width: number; height: number }[]
}

function sha256File(filePath: string): string {
  return createHash('sha256').update(readFileSync(filePath)).digest('hex')
}

function collectFiles(rootDir: string): { relPath: string; kind: 'image' | 'other'; size: number; sha256: string }[] {
  const entries: { relPath: string; kind: 'image' | 'other'; size: number; sha256: string }[] = []
  function walk(current: string, prefix: string) {
    for (const dirent of readdirSync(current, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(current, dirent.name)
      const rel = prefix ? `${prefix}/${dirent.name}` : dirent.name
      if (dirent.isDirectory()) walk(full, rel)
      else if (dirent.isFile()) {
        const ext = path.extname(dirent.name).toLowerCase()
        entries.push({
          relPath: rel,
          kind: IMAGE_EXTS.has(ext) ? 'image' : 'other',
          size: statSync(full).size,
          sha256: sha256File(full),
        })
      }
    }
  }
  walk(rootDir, '')
  return entries
}

function datasetFingerprint(files: { relPath: string; sha256: string }[]): string {
  const hash = createHash('sha256')
  for (const f of files) hash.update(`${f.relPath}\0${f.sha256}\n`)
  return hash.digest('hex')
}

function generateImages(
  python: string,
  theme: 'tea' | 'disease' | 'pcb',
  targetDir: string,
  count: number,
  seed: number,
  flags: string[] = [],
): GeneratedPicture[] {
  mkdirSync(targetDir, { recursive: true })
  const out = execFileSync(
    python,
    [path.join(import.meta.dirname, 'sample_images.py'), theme, targetDir, String(count), String(seed), ...flags],
    { encoding: 'utf8' },
  )
  return JSON.parse(out) as GeneratedPicture[]
}

async function seedManagedDataset(
  db: ProjectRepository,
  projectId: string,
  options: {
    id: string
    name: string
    sourceKind: 'local' | 'derived'
    sourceRef: string
    filesDir: string
    parentDatasetId?: string | null
    recipeId?: string | null
    recipeName?: string | null
    recipeRevision?: number | null
  },
) {
  const files = collectFiles(options.filesDir)
  const imageCount = files.filter((f) => f.kind === 'image').length
  const totalBytes = files.reduce((sum, f) => sum + f.size, 0)
  return db.commitDataset(projectId, {
    id: options.id,
    name: options.name,
    sourceKind: options.sourceKind,
    sourceRef: options.sourceRef,
    sourceVersion: null,
    license: 'Synthetic sample data',
    sourceUrl: null,
    fingerprint: datasetFingerprint(files),
    fileCount: files.length,
    imageCount,
    totalBytes,
    parentDatasetId: options.parentDatasetId ?? null,
    recipeId: options.recipeId ?? null,
    recipeName: options.recipeName ?? null,
    recipeRevision: options.recipeRevision ?? null,
  }, files)
}

async function seedAnnotations(
  db: ProjectRepository,
  readImage: ReturnType<typeof projectImages>,
  projectId: string,
  datasetId: string,
  filesDir: string,
  classes: { id: string; name: string; color: string }[],
  pictures: GeneratedPicture[],
  reviewCount: number,
) {
  const dirId = managedDirectoryId(datasetId)
  const dirPath = managedDirectoryPath(datasetId)
  let revision = db.annotations(
    { projectId, directoryId: dirId, directoryPath: dirPath, name: pictures[0].relPath },
    await readImage('inspect', filesDir, pictures[0].relPath) as ImageSource,
  ).revision

  for (const pic of pictures.slice(0, reviewCount)) {
    const source = await readImage('inspect', filesDir, pic.relPath) as ImageSource
    revision = db.saveAnnotations(
      { projectId, directoryId: dirId, directoryPath: dirPath, name: pic.relPath },
      source,
      {
        revision,
        fingerprint: source.fingerprint,
        reviewed: true,
        classes,
        boxes: pic.boxes.map((b, idx) => ({
          id: `box-${idx + 1}`,
          classId: b.class,
          x: b.x,
          y: b.y,
          width: b.width,
          height: b.height,
        })),
      },
    ).revision
  }
}

async function main() {
  const python = pythonCandidates(REPOSITORY, process.platform)[0].file
  if (!existsSync(python)) {
    throw new Error('Sample seeding needs the Python environment in .venv. See docs/DEVELOPMENT.md.')
  }

  const config = loadConfig()
  const status = openWorkspace(config)
  if (status.state !== 'ready') {
    throw new Error(`Workspace is not ready (${status.state}): ${status.message}`)
  }

  const db = new ProjectRepository(config.database, { create: false })
  const readImage = projectImages(config.root)

  try {
    // 1. Tea leaf detection (existing seed project): Full ML detection workflow
    let tea = db.list().find((p) => p.id === 'seed-tea-leaf-detection')
    if (!tea) {
      tea = db.create({
        name: 'Tea leaf detection',
        description: 'Detect healthy tea leaves, blight spots and insect bites across field batches.',
        purpose: 'Full detection pipeline: import, label, preprocess, export YOLO and train.',
        tags: ['sample', 'agriculture', 'detection'],
        modelIds: ['leaf-detection-v1', 'yolo11n'],
        directories: [],
        workflow: presetWorkflow('all'),
      })
    }

    const teaDatasets = db.datasets(tea.id)
    if (teaDatasets.length === 0) {
      const dsId = 'sample-tea-batch-1'
      const filesDir = path.join(config.workspaceRoot, 'projects', tea.id, 'datasets', dsId, 'files')
      const pics = generateImages(python, 'tea', filesDir, 28, 101, ['--subfolders'])
      await seedManagedDataset(db, tea.id, {
        id: dsId,
        name: 'Tea leaves — batch 1',
        sourceKind: 'local',
        sourceRef: 'tea-leaves-batch-1',
        filesDir,
      })

      const teaClasses = [
        { id: 'healthy_leaf', name: 'Healthy leaf', color: '#22c55e' },
        { id: 'blight_spot', name: 'Blight spot', color: '#f59e0b' },
        { id: 'insect_bite', name: 'Insect bite', color: '#ef4444' },
      ]
      // Review 20 images (including empty backgrounds at the end if we pick indices cleanly)
      const toReview = [...pics.slice(0, 18), ...pics.slice(-2)]
      await seedAnnotations(db, readImage, tea.id, dsId, filesDir, teaClasses, toReview, toReview.length)

      // Two saved preprocessing recipes (first with 2 revisions so version history is populated)
      if (db.recipes(tea.id).length === 0) {
        const letterboxStepsV1 = [
          { op: 'letterbox', enabled: true, params: { width: 512, height: 512, color: 114 } },
        ]
        const letterboxStepsV2 = [
          { op: 'clahe', enabled: true, params: { clip_limit: 2, tile_grid_size: 8 } },
          { op: 'letterbox', enabled: true, params: { width: 640, height: 640, color: 114 } },
        ]
        const rec = db.createRecipe(tea.id, { name: 'Resize 640 letterbox', steps: letterboxStepsV1 })
        db.updateRecipe(tea.id, rec.id, { revision: rec.revision, steps: letterboxStepsV2 })

        db.createRecipe(tea.id, {
          name: 'High-contrast edges',
          steps: [
            { op: 'grayscale', enabled: true, params: {} },
            { op: 'clahe', enabled: true, params: { clip_limit: 3, tile_grid_size: 8 } },
            { op: 'sharpen', enabled: true, params: { amount: 1.2, sigma: 1 } },
          ],
        })
      }

      // Update project metadata, workflow, default image source, and models
      db.update(tea.id, {
        description: 'Detect healthy tea leaves, blight spots and insect bites across field batches.',
        purpose: 'Full YOLO detection workflow: label, preprocess, export dataset and train.',
        tags: ['sample', 'agriculture', 'detection'],
        modelIds: ['leaf-detection-v1', 'yolo11n'],
        directories: [],
        defaultImageDirectoryId: managedDirectoryId(dsId),
        workflow: presetWorkflow('all'),
        outputDefaults: {
          folderName: 'tea-leaves',
          layout: 'by-folder',
          pattern: 'tea_{index:04}',
          startIndex: 1,
          padding: 4,
          content: 'both',
        },
      })

      // Export one ready-to-train YOLO dataset inside the project
      const managedGrant = { root: filesDir, path: managedDirectoryPath(dsId), recursive: true }
      await datasetExport(config.root).prepare(
        db,
        {
          project: tea.id,
          sources: [{ directory: managedDirectoryId(dsId), grant: 'tea-src' }],
          destination: { inProject: true },
          format: 'yolo-detect',
          split: { train: 70, val: 20, test: 10 },
          seed: 42,
          keepFrames: false,
          skipProblems: false,
          recipe: null,
        },
        (id) => (id === 'tea-src' ? managedGrant : undefined),
        () => undefined,
        config.workspaceRoot,
      )()

      // Save a sample Graph flow
      if (!db.graph(tea.id).content) {
        db.saveGraph(tea.id, {
          revision: 0,
          content: {
            activeFlowId: 'flow-main',
            flows: [{
              id: 'flow-main',
              name: 'Detection pipeline',
              viewport: { x: 40, y: 40, zoom: 1 },
              nodes: [
                { id: 'n-data', type: 'graphNode', position: { x: 60, y: 120 }, data: { kind: 'directory', refId: managedDirectoryId(dsId) } },
                { id: 'n-base', type: 'graphNode', position: { x: 380, y: 60 }, data: { kind: 'model', refId: 'yolo11n' } },
                { id: 'n-leaf', type: 'graphNode', position: { x: 380, y: 220 }, data: { kind: 'model', refId: 'leaf-detection-v1' } },
              ],
              edges: [
                { id: 'e-1', source: 'n-data', target: 'n-base', type: 'graphEdge', data: { kind: 'trains' } },
                { id: 'e-2', source: 'n-data', target: 'n-leaf', type: 'graphEdge', data: { kind: 'evaluates' } },
              ],
            }],
          },
        })
      }
      console.log('Seeded "Tea leaf detection" (28 images in 2 subfolders, 20 reviewed, 2 recipes, 1 YOLO export, 1 graph).')
    } else {
      console.log('Skipped "Tea leaf detection" (already has managed datasets).')
    }

    // 2. Leaf disease classes (existing seed project): Process -> Label workflow with derived processed dataset
    let disease = db.list().find((p) => p.id === 'seed-leaf-disease-classes')
    if (!disease) {
      disease = db.create({
        name: 'Leaf disease classes',
        description: 'Enhance macro leaf images first, then label rust and chlorosis lesions.',
        purpose: 'Process-then-label workflow demonstrating derived processed datasets.',
        tags: ['sample', 'agriculture', 'preprocessing'],
        modelIds: ['yolo11n-cls', 'yolo11s-cls'],
        directories: [],
        workflow: presetWorkflow('process-and-label'),
      })
    }

    const diseaseDatasets = db.datasets(disease.id)
    const rawDsId = 'sample-disease-raw'
    const rawFilesDir = path.join(config.workspaceRoot, 'projects', disease.id, 'datasets', rawDsId, 'files')
    if (!diseaseDatasets.some((d) => d.id === rawDsId)) {
      const pics = generateImages(python, 'disease', rawFilesDir, 16, 202)
      await seedManagedDataset(db, disease.id, {
        id: rawDsId,
        name: 'Field leaf samples',
        sourceKind: 'local',
        sourceRef: 'field-leaf-samples',
        filesDir: rawFilesDir,
      })

      const diseaseClasses = [
        { id: 'rust', name: 'Rust pustule', color: '#f97316' },
        { id: 'chlorosis', name: 'Chlorosis patch', color: '#eab308' },
        { id: 'healthy', name: 'Healthy tissue', color: '#22c55e' },
      ]
      await seedAnnotations(db, readImage, disease.id, rawDsId, rawFilesDir, diseaseClasses, pics, 10)
    }

    const boostSteps: PipelineStep[] = [
      { id: 's1', op: 'clahe', enabled: true, params: { clip_limit: 2.5, tile_grid_size: 8 } },
      { id: 's2', op: 'sharpen', enabled: true, params: { amount: 1.0, sigma: 1.0 } },
    ]
    const existingRecipe = db.recipes(disease.id).find((r) => r.name === 'Contrast boost')
    const recipe = existingRecipe ?? db.createRecipe(disease.id, {
      name: 'Contrast boost',
      steps: boostSteps.map(({ id: _, ...rest }) => rest),
    })

    const derivedId = 'sample-disease-processed'
    if (!diseaseDatasets.some((d) => d.id === derivedId)) {
      const derivedParent = path.join(config.workspaceRoot, 'projects', disease.id, 'datasets', derivedId)
      const derivedStage = path.join(derivedParent, '.stage')
      const derivedFilesDir = path.join(derivedParent, 'files')
      rmSync(derivedStage, { recursive: true, force: true })
      rmSync(derivedFilesDir, { recursive: true, force: true })
      mkdirSync(derivedStage, { recursive: true })
      mkdirSync(derivedFilesDir, { recursive: true })

      const batchOut = JSON.parse(execFileSync(
        python,
        ['-m', 'vision.project_batch'],
        {
          cwd: config.root,
          encoding: 'utf8',
          input: JSON.stringify({
            source: rawFilesDir,
            destination: derivedStage,
            name: 'contrast-boost',
            steps: toPipeline(boostSteps),
          }),
        },
      )) as { status: string; value?: { path: string }; message?: string }
      if (batchOut.status !== 'ok' || !batchOut.value?.path) {
        throw new Error(`Derived sample batch failed: ${batchOut.message ?? 'unknown error'}`)
      }
      for (const entry of readdirSync(batchOut.value.path, { withFileTypes: true })) {
        if (!entry.isFile() || entry.name === 'manifest.json') continue
        renameSync(path.join(batchOut.value.path, entry.name), path.join(derivedFilesDir, entry.name))
      }
      rmSync(derivedStage, { recursive: true, force: true })

      await seedManagedDataset(db, disease.id, {
        id: derivedId,
        name: 'Field leaf samples (Contrast boost)',
        sourceKind: 'derived',
        sourceRef: 'Field leaf samples',
        filesDir: derivedFilesDir,
        parentDatasetId: rawDsId,
        recipeId: recipe.id,
        recipeName: recipe.name,
        recipeRevision: recipe.revision,
      })

      db.update(disease.id, {
        description: 'Enhance macro leaf images first, then label rust and chlorosis lesions.',
        purpose: 'Process -> Label workflow with a derived processed dataset.',
        tags: ['sample', 'agriculture', 'preprocessing'],
        modelIds: ['yolo11n-cls', 'yolo11s-cls'],
        directories: [],
        defaultImageDirectoryId: managedDirectoryId(derivedId),
        workflow: presetWorkflow('process-and-label'),
        outputDefaults: {
          folderName: 'leaf-diseases',
          layout: 'flat',
          pattern: 'leaf_{index:04}',
          startIndex: 1,
          padding: 4,
          content: 'both',
        },
      })
      console.log('Seeded "Leaf disease classes" (16 raw images + 16 derived processed images, 10 reviewed, 1 recipe).')
    } else {
      console.log('Skipped "Leaf disease classes" (already has managed datasets).')
    }

    // 3. PCB defect inspection (new sample project): Focused Label & Organize workflow + inert YOLO labels ready to import
    let pcb = db.list().find((p) => p.name.toLowerCase() === 'pcb defect inspection')
    if (!pcb) {
      pcb = db.create({
        name: 'PCB defect inspection',
        description: 'Label solder bridges, missing pads and misaligned ICs, then organize clean named outputs.',
        purpose: 'Focused labeling and output delivery without training clutter.',
        tags: ['sample', 'manufacturing', 'qc'],
        modelIds: [],
        directories: [],
        workflow: presetWorkflow('label'),
        outputDefaults: {
          folderName: 'pcb-defects',
          layout: 'flat',
          pattern: 'pcb_{index:04}',
          startIndex: 1,
          padding: 4,
          content: 'both',
        },
      })
    }

    if (db.datasets(pcb.id).length === 0) {
      const dsA = `sample-pcb-a-${randomUUID().slice(0, 8)}`
      const dirA = path.join(config.workspaceRoot, 'projects', pcb.id, 'datasets', dsA, 'files')
      const picsA = generateImages(python, 'pcb', dirA, 18, 303)
      await seedManagedDataset(db, pcb.id, {
        id: dsA,
        name: 'Board inspection batch A',
        sourceKind: 'local',
        sourceRef: 'pcb-batch-a',
        filesDir: dirA,
      })

      const pcbClasses = [
        { id: 'solder_bridge', name: 'Solder bridge', color: '#38bdf8' },
        { id: 'missing_pad', name: 'Missing pad', color: '#f43f5e' },
        { id: 'misaligned_ic', name: 'Misaligned IC', color: '#a855f7' },
      ]
      await seedAnnotations(db, readImage, pcb.id, dsA, dirA, pcbClasses, picsA, 12)

      // Second dataset with inert YOLO .txt files so users can test "Import YOLO labels" in DataTab!
      const dsB = `sample-pcb-b-${randomUUID().slice(0, 8)}`
      const dirB = path.join(config.workspaceRoot, 'projects', pcb.id, 'datasets', dsB, 'files')
      generateImages(python, 'pcb', dirB, 8, 404, ['--write-yolo'])
      await seedManagedDataset(db, pcb.id, {
        id: dsB,
        name: 'Pre-labeled batch B (YOLO .txt)',
        sourceKind: 'local',
        sourceRef: 'pcb-batch-b-yolo',
        filesDir: dirB,
      })

      db.update(pcb.id, {
        defaultImageDirectoryId: managedDirectoryId(dsA),
      })
      console.log('Seeded "PCB defect inspection" (18 images + 8 images with importable YOLO .txt labels, 12 reviewed).')
    } else {
      console.log('Skipped "PCB defect inspection" (already has managed datasets).')
    }
  } finally {
    db.close()
  }
}

await main()

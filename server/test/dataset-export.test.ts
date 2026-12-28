import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import type { ImageSource } from '@scope/shared/annotationSchema'
import type { DatasetProgress } from '@scope/shared/datasetSchema'
import { datasetExport } from '../src/DatasetExport.ts'
import { projectImages } from '../src/ProjectImages.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { pythonCandidates } from '../src/process.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file

test('exports saved annotations as a YOLO dataset', {
  skip: !existsSync(python) && 'Requires the workspace Python environment with Pillow',
}, async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-dataset-')))
  const db = new ProjectRepository(path.join(base, 'projects.sqlite'))
  try {
    const photos = path.join(base, 'photos')
    const out = path.join(base, 'out')
    await mkdir(photos)
    await mkdir(out)
    execFileSync(python, ['-c', `
from PIL import Image
import sys
for i, color in enumerate(("red", "green", "blue", "white", "black")):
    Image.new("RGB", (100, 50), color).save(f"{sys.argv[1]}/{i}.png")
`, photos])
    const project = db.create({ name: 'Leaves', modelIds: [], directories: [
      { id: 'in', path: photos, access: 'read' }, { id: 'out', path: out, access: 'write' }, { id: 'ro', path: out, access: 'read' },
    ] })
    const classes = [{ id: 'leaf', name: 'leaf', color: '#3987e5' }, { id: 'stem', name: 'stem', color: '#d95926' }]
    const read = projectImages(root)
    for (const [index, name] of ['0.png', '1.png', '2.png', '3.png'].entries()) {
      const source = await read('inspect', photos, name) as ImageSource
      db.saveAnnotations({ projectId: project.id, directoryId: 'in', directoryPath: photos, name }, source, {
        revision: index, fingerprint: source.fingerprint, classes,
        boxes: index === 3 ? [] : [{ id: 'b', classId: index ? 'stem' : 'leaf', x: 0.1, y: 0.2, width: 0.4, height: 0.3 }],
      })
    }
    const recipe = db.createRecipe(project.id, { name: 'Bad', steps: [
      { op: 'invert', enabled: false, params: {} }, { op: 'crop', enabled: true, params: { x1: 9, y1: 9, x2: 1, y2: 1 } },
    ] })
    const grants: Record<string, { root: string; path: string }> = { p: { root: photos, path: photos }, o: { root: out, path: out } }
    const grant = (id: string) => grants[id]
    const job = datasetExport(root)
    const { check } = job
    // Only the grant given for saving is a destination.
    const prepare = (store: ProjectRepository, input: unknown, sources: typeof grant) =>
      job.prepare(store, input, sources, (id) => id === 'o' ? grants.o : undefined)
    const request = {
      project: project.id, sources: [{ directory: 'in', grant: 'p' }], destination: { grant: 'o' },
      split: { train: 50, val: 50, test: 0 }, seed: 3, keepFrames: false, skipProblems: false, recipe: null,
    }

    const summary = await check(db, request, grant)
    assert.deepEqual([summary.labeled, summary.empty, summary.unreviewed, summary.problemCount], [3, 1, 1, 0])
    assert.deepEqual(summary.classes.map(({ name, images, boxes }) => [name, images, boxes]), [['leaf', 1, 1], ['stem', 2, 2]])

    const refused: [object, number][] = [
      [{ split: { train: 90, val: 20, test: 0 } }, 400], [{ split: { train: 100, val: 0, test: 0 } }, 400],
      [{ sources: [...request.sources, ...request.sources] }, 400], [{ sources: [{ directory: 'in', grant: 'x' }] }, 403],
      [{ destination: { grant: 'x' } }, 403], [{ destination: { grant: 'p' } }, 403],
      [{ sources: [{ directory: 'out', grant: 'o' }] }, 403], [{ recipe: { id: recipe.id, revision: 9 } }, 409],
    ]
    for (const [change, status] of refused) assert.throws(() => prepare(db, { ...request, ...change }, grant), { status })
    await assert.rejects(prepare(db, { ...request, recipe: { id: recipe.id, revision: 1 } }, grant)(), {
      status: 422, message: /^0\.png: .*\(step 2 of the recipe, Crop\)$/,
    })
    assert.deepEqual(await readdir(out), [])

    const progress: DatasetProgress[] = []
    const result = await prepare(db, request, grant)((next) => progress.push(next))
    assert.equal(result.path, path.join(out, 'leaves-v1'))
    assert.deepEqual([result.counts.train?.images, result.counts.val?.images, result.counts.test], [2, 2, undefined])
    assert.deepEqual(progress.at(-1), { phase: 'write', done: 4, total: 4 })
    const manifest = JSON.parse(await readFile(path.join(result.path, 'manifest.json'), 'utf8'))
    assert.deepEqual([manifest.annotationRevision, manifest.seed, manifest.images.length], [4, 3, 4])
    const second = manifest.images[1]
    assert.equal(await readFile(path.join(result.path, 'labels', second.split, second.file.replace('.png', '.txt')), 'utf8'), '1 0.300000 0.350000 0.400000 0.300000\n')

    assert.equal(result.listed, true)
    const [saved] = db.exports(project.id)
    assert.deepEqual([saved.name, saved.path, saved.present, saved.seed, saved.recipe, saved.counts],
      ['leaves-v1', result.path, true, 3, null, result.counts])

    await rm(path.join(photos, '1.png'))
    const after = await check(db, request, grant)
    assert.deepEqual(after.problems, [{ directory: 'in', name: '1.png', reason: 'missing' }])
    await assert.rejects(prepare(db, request, grant)(), { status: 409, message: /1\.png \(missing\)/ })
    assert.equal((await prepare(db, { ...request, skipProblems: true }, grant)()).leftOut, 1)
    assert.deepEqual((await readdir(out)).sort(), ['leaves-v1', 'leaves-v2'])

    // Newest first. A deleted folder is noticed, and its version number and place are used again.
    assert.deepEqual(db.exports(project.id).map((entry) => entry.name), ['leaves-v2', 'leaves-v1'])
    await rm(path.join(out, 'leaves-v2'), { recursive: true })
    assert.deepEqual(db.exports(project.id).map((entry) => entry.present), [false, true])
    await prepare(db, { ...request, skipProblems: true, seed: 8 }, grant)()
    assert.deepEqual(db.exports(project.id).map((entry) => [entry.name, entry.seed, entry.present]), [['leaves-v2', 8, true], ['leaves-v1', 3, true]])
    const other = db.create({ name: 'Other', modelIds: [], directories: [] })
    assert.throws(() => db.removeExport(other.id, saved.id), { status: 404 })
    db.removeExport(project.id, saved.id)
    assert.deepEqual(db.exports(project.id).map((entry) => entry.name), ['leaves-v2'])
    assert.ok(existsSync(path.join(result.path, 'manifest.json')))
  } finally {
    db.close()
    await rm(base, { recursive: true, force: true })
  }
})

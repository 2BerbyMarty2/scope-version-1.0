import assert from 'node:assert/strict'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { findExports, MAX_MANIFEST_BYTES } from '../src/ExportFinder.ts'
import { pythonCandidates } from '../src/process.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file

const manifest = (change: Record<string, unknown> = {}) => ({
  manifestVersion: 1, createdAt: '2026-01-02T03:04:05+00:00', project: { id: 'p1', name: 'Leaves' },
  classes: [{ id: 'leaf', name: 'leaf' }], annotationRevision: 3,
  recipe: { id: 'r', name: 'Gray', revision: 2, steps: [] }, split: { train: 50, val: 50, test: 0 }, seed: 7,
  keepFrames: false, counts: { train: { images: 1, boxes: [1] }, val: { images: 1, boxes: [0] } },
  leftOut: [{ name: 'x.png', reason: 'missing' }],
  images: ['train', 'val'].map((split, index) => ({
    file: `00000${index}_a.png`, split, width: 10, height: 10, sha256: 'a'.repeat(64),
    boxes: index ? 0 : 1, cutBoxes: index, droppedBoxes: 0, source: { folder: 'in', name: 'a.png', fingerprint: 'f' },
  })),
  ...change,
})

async function dataset(folder: string, content: unknown = manifest()) {
  for (const kind of ['images', 'labels']) {
    for (const split of ['train', 'val']) await mkdir(path.join(folder, kind, split), { recursive: true })
  }
  await writeFile(path.join(folder, 'data.yaml'), 'train: images/train\n')
  await writeFile(path.join(folder, 'manifest.json'), typeof content === 'string' ? content : JSON.stringify(content))
}

async function withFolder(run: (base: string) => Promise<void>) {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-find-')))
  try {
    await run(base)
  } finally {
    await rm(base, { recursive: true, force: true })
  }
}

test('reads the datasets in a folder and its subfolders, oldest first', () => withFolder(async (base) => {
  const out = path.join(base, 'out')
  await dataset(path.join(out, 'b-renamed'))
  await dataset(path.join(out, 'z-older'), manifest({ createdAt: '2025-01-01T00:00:00+00:00', recipe: null }))
  await mkdir(path.join(out, 'photos'))
  await dataset(path.join(out, '.scope-export-unfinished'))
  await dataset(path.join(out, 'nested', 'too-deep'))

  const found = await findExports(out, 'p1')
  assert.equal(found.skipped, 0)
  assert.deepEqual(found.map((entry) => entry.name), ['z-older', 'b-renamed'])
  assert.deepEqual({ ...found[1] }, {
    name: 'b-renamed', path: path.join(out, 'b-renamed'), counts: manifest().counts, classes: ['leaf'],
    format: 'yolo-detect', leftOut: 1, cutBoxes: 1, droppedBoxes: 0, createdAt: '2026-01-02T03:04:05.000Z',
    split: { train: 50, val: 50, test: 0 }, seed: 7, recipe: { name: 'Gray', revision: 2 },
  })
  assert.equal(found[0].recipe, null)

  // The chosen folder may be a dataset itself.
  assert.deepEqual((await findExports(path.join(out, 'b-renamed'), 'p1')).map((entry) => entry.name), ['b-renamed'])
}))

test('skips and counts datasets it cannot use', () => withFolder(async (base) => {
  const out = path.join(base, 'out')
  const bad: [string, unknown][] = [
    ['other-project', manifest({ project: { id: 'p2', name: 'Leaves' } })],
    ['extra-key', manifest({ download: 'print()' })],
    ['new-version', manifest({ manifestVersion: 2 })],
    ['wrong-counts', manifest({ counts: { train: { images: 9, boxes: [1] }, val: { images: 1, boxes: [0] } } })],
    ['wrong-classes', manifest({ classes: [{ id: 'a', name: 'a' }, { id: 'b', name: 'b' }] })],
    ['not-json', '{'],
  ]
  for (const [name, content] of bad) await dataset(path.join(out, name), content)
  for (const [name, missing] of [['no-yaml', 'data.yaml'], ['no-train', 'images/train'], ['no-val', 'images/val']]) {
    await dataset(path.join(out, name))
    await rm(path.join(out, name, missing), { recursive: true })
  }
  await dataset(path.join(out, 'huge'))
  await truncate(path.join(out, 'huge', 'manifest.json'), MAX_MANIFEST_BYTES + 1)

  const found = await findExports(out, 'p1')
  assert.deepEqual([found.length, found.skipped], [0, bad.length + 4])
}))

test('reads COCO and Pascal VOC datasets and wants their files', () => withFolder(async (base) => {
  const out = path.join(base, 'out')
  const layouts = {
    'coco-detect': ['images/train', 'images/val', 'annotations/instances_train.json', 'annotations/instances_val.json'],
    'voc-detect': ['JPEGImages/', 'Annotations/', 'ImageSets/Main/train.txt', 'ImageSets/Main/val.txt'],
  }
  const write = async (folder: string, format: string, entries: string[]) => {
    for (const entry of entries) {
      const isFile = /\.(json|txt)$/.test(entry)
      await mkdir(path.join(folder, isFile ? path.dirname(entry) : entry), { recursive: true })
      if (isFile) await writeFile(path.join(folder, entry), '')
    }
    await writeFile(path.join(folder, 'manifest.json'), JSON.stringify(manifest({ format })))
  }
  for (const [format, entries] of Object.entries(layouts)) {
    await write(path.join(out, format), format, entries)
    await write(path.join(out, `${format}-incomplete`), format, entries.slice(0, -1))
  }
  await write(path.join(out, 'unknown'), 'tfrecord', layouts['coco-detect'])

  const found = await findExports(out, 'p1')
  assert.deepEqual(found.map((entry) => [entry.name, entry.format]).sort(), [['coco-detect', 'coco-detect'], ['voc-detect', 'voc-detect']])
  assert.equal(found.skipped, 3)
}))

test('does not follow links out of the folder', { skip: process.platform === 'win32' && 'Needs symbolic links' }, () => withFolder(async (base) => {
  const out = path.join(base, 'out')
  const outside = path.join(base, 'outside')
  await dataset(outside)
  await mkdir(out)
  await symlink(outside, path.join(out, 'linked-folder'))
  for (const [name, linked] of [['linked-manifest', 'manifest.json'], ['linked-yaml', 'data.yaml'], ['linked-images', 'images']]) {
    await dataset(path.join(out, name))
    await rm(path.join(out, name, linked), { recursive: true })
    await symlink(path.join(outside, linked), path.join(out, name, linked))
  }
  const found = await findExports(out, 'p1')
  assert.deepEqual([found.length, found.skipped], [0, 3])

  await symlink(outside, path.join(base, 'link'))
  await assert.rejects(findExports(path.join(base, 'link'), 'p1'), { status: 404 })
  await assert.rejects(findExports(path.join(base, 'gone'), 'p1'), { status: 404 })
}))

for (const format of ['yolo-detect', 'coco-detect', 'voc-detect']) test(`finds a ${format} dataset written by the Python exporter after it was moved`, {
  skip: !existsSync(python) && 'Requires the workspace Python environment with Pillow',
}, () => withFolder(async (base) => {
  const photos = path.join(base, 'photos')
  const out = path.join(base, 'out')
  await mkdir(photos)
  await mkdir(out)
  const script = `
import json, sys
from PIL import Image
from file_manager import Directory, project_images
from dataset_export.dataset import export
photos, out, layout = sys.argv[1:]
items = []
for i, color in enumerate(("red", "green", "blue", "white")):
    name = f"{i}.png"
    Image.new("RGB", (100, 50), color).save(f"{photos}/{name}")
    source = project_images.run("inspect", photos, "read", name)["value"]
    items.append({"source": 0, "name": name, "fingerprint": source["fingerprint"], "revision": source["sourceRevision"],
                  "boxes": [[i % 2, 0.1, 0.2, 0.4, 0.3]] if i < 3 else []})
print(json.dumps(export({"format": layout, "sources": [photos], "destination": out, "items": items, "project": {"id": "p1", "name": "Leaves"},
    "classes": [{"id": "a", "name": "leaf"}, {"id": "b", "name": "stem"}], "annotationRevision": 4, "recipe": None, "steps": [],
    "split": {"train": 50, "val": 50, "test": 0}, "seed": 3, "keepFrames": False, "skipProblems": False})))
`
  const reply = JSON.parse(execFileSync(python, ['-c', script, photos, out, format], { cwd: root, encoding: 'utf8' }))
  assert.equal(reply.status, 'ok', reply.message)
  const moved = path.join(base, 'elsewhere', 'renamed')
  await mkdir(path.dirname(moved))
  await rename(reply.value.path, moved)

  const found = await findExports(path.dirname(moved), 'p1')
  assert.equal(found.skipped, 0)
  const [entry] = found
  assert.equal(entry.format, format)
  assert.deepEqual([entry.name, entry.path, entry.counts, entry.classes, entry.seed, entry.recipe, entry.leftOut, entry.cutBoxes],
    ['renamed', moved, reply.value.counts, ['leaf', 'stem'], 3, null, 0, 0])
  assert.equal(JSON.parse(await readFile(path.join(moved, 'manifest.json'), 'utf8')).createdAt.slice(0, 19), entry.createdAt.slice(0, 19))

  await cp(moved, path.join(path.dirname(moved), 'copy'), { recursive: true })
  assert.equal((await findExports(path.dirname(moved), 'p1')).length, 2)
}))

test('a found dataset whose folder moved keeps its record', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'scope-found-'))
  const db = new ProjectRepository(path.join(directory, 'projects.sqlite'))
  try {
    const project = db.create({ name: 'Found', modelIds: [], directories: [{ id: 'd', path: '/out', access: 'write' }] })
    const entry = {
      name: 'found-v1', path: path.join(directory, 'gone'), counts: { train: { images: 1, boxes: [1] } }, classes: ['leaf'],
      leftOut: 0, cutBoxes: 0, droppedBoxes: 0, createdAt: new Date().toISOString(),
      split: { train: 80, val: 20, test: 0 }, seed: 0, recipe: null,
    }
    assert.equal(db.addFoundExports(project.id, 'd', '/out', [entry]), 1)
    assert.equal(db.addFoundExports(project.id, 'd', '/out', [entry]), 0)
    const [first] = db.exports(project.id)
    const moved = { ...entry, name: 'moved-v1', path: path.join(directory, 'moved') }
    assert.equal(db.addFoundExports(project.id, 'd', '/out', [moved]), 1)
    assert.deepEqual(db.exports(project.id).map((record) => [record.id, record.name]), [[first.id, 'moved-v1']])
    assert.throws(() => db.addFoundExports(project.id, 'd', '/else', [entry]), { status: 403 })
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

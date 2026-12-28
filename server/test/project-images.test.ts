import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { cp, mkdtemp, mkdir, realpath, rename, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { projectImages } from '../src/ProjectImages.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { pythonCandidates } from '../src/process.ts'
import type { ImageSource } from '../../client/src/data/annotationSchema.ts'

const root = fileURLToPath(new URL('../..', import.meta.url))
const python = pythonCandidates(root, process.platform)[0].file

test('reads real images and bounded thumbnails only from the assigned readable folder', {
  skip: !existsSync(python) && 'Requires the workspace Python environment with Pillow',
}, async () => {
  const fixture = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-images-')))
  try {
    const first = path.join(fixture, 'first')
    const second = path.join(fixture, 'second')
    await mkdir(first)
    await mkdir(second)
    execFileSync(python, ['-c', `
from pathlib import Path
from PIL import Image
import sys
first, second = map(Path, sys.argv[1:])
Image.new("RGB", (600, 300), "red").save(first / "photo.jpg")
Image.new("RGB", (200, 500), "blue").save(first / "portrait.png")
Image.new("RGB", (320, 640), "green").save(second / "photo.jpg")
(first / "ignore.txt").write_text("not an image")
`, first, second])

    await symlink(path.join(second, 'photo.jpg'), path.join(first, 'linked.jpg'), 'file')
    const run = projectImages(root)
    type Page = { images: { name: string; revision: string; review: string }[]; next: number | null; reviewed: number; needsCheck: number; total: number; selectedIndex: number | null }
    const result = await run('list', first, '0') as Page
    assert.deepEqual(result.images.map(({ name }) => name), ['photo.jpg', 'portrait.png'])
    assert.equal(result.next, null)
    const reviewPage = await run('list', first, '0', 'read', '', {
      anchor: 'photo.jpg', delta: 1,
      reviews: [
        { name: 'photo.jpg', revision: result.images[0].revision, empty: true },
        { name: 'portrait.png', revision: 'old-version', empty: false },
        { name: 'missing.jpg', revision: 'old-version', empty: true },
      ],
    }) as Page
    assert.equal(reviewPage.total, 2)
    assert.equal(reviewPage.reviewed, 1)
    assert.equal(reviewPage.needsCheck, 1)
    assert.equal(reviewPage.selectedIndex, 1)
    assert.deepEqual(reviewPage.images.map(({ review }) => review), ['empty', 'check'])
    await assert.rejects(run('list', first, '0', 'write'), { status: 403 })
    await assert.rejects(run('image', first, 'linked.jpg'), { status: 403 })
    await assert.rejects(run('image', first, '../second/photo.jpg'), { status: 403 })

    async function dimensions(operation: 'thumbnail' | 'image', folder: string, name: string) {
      const result = await run(operation, folder, name) as { mime: string; bytes: Buffer }
      const size = execFileSync(python, ['-c', 'import io,sys; from PIL import Image; print(*Image.open(io.BytesIO(sys.stdin.buffer.read())).size)'], { input: result.bytes })
      return size.toString().trim()
    }
    assert.equal(await dimensions('thumbnail', first, 'photo.jpg'), '192 96')
    assert.equal(await dimensions('thumbnail', first, 'portrait.png'), '77 192')
    assert.equal(await dimensions('image', first, 'photo.jpg'), '600 300')
    assert.equal(await dimensions('image', second, 'photo.jpg'), '320 640')
    await assert.rejects(run('list', path.join(fixture, 'gone'), '0'), { status: 404 })
  } finally {
    await rm(fixture, { recursive: true, force: true })
  }
})

test('saved labels follow images when a folder is reassigned, moved, renamed or copied', {
  skip: !existsSync(python) && 'Requires the workspace Python environment with Pillow',
}, async () => {
  const fixture = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-reconnect-')))
  const db = new ProjectRepository(path.join(fixture, 'projects.sqlite'))
  try {
    const read = projectImages(root)
    const photos = path.join(fixture, 'photos')
    await mkdir(photos)
    execFileSync(python, ['-c', `
from PIL import Image
import sys
for name, color in (("a.png", "red"), ("b.png", "blue"), ("c.png", "green")):
    Image.new("RGB", (40, 20), color).save(sys.argv[1] + "/" + name)
`, photos])
    const project = db.create({ name: 'Labels', modelIds: [], directories: [{ id: 'one', path: photos, access: 'read' }] })
    const classes = [{ id: 'leaf', name: 'Leaf', color: '#00805a' }]
    const box = (id: string) => [{ id, classId: 'leaf', x: 0.1, y: 0.2, width: 0.3, height: 0.4 }]

    type Page = { images: { name: string; review: string }[]; moved: [number, string][] }
    // What the list route does: read the folder, then move the labels it recognized.
    async function list(directoryId: string, directoryPath: string) {
      const identity = { projectId: project.id, directoryId, directoryPath }
      const page = await read('list', directoryPath, '0', 'read', '', { reviews: db.imageReviews(identity) }) as Page
      db.reconnect(identity, page.moved)
      return page.images.map(({ name, review }) => `${name} ${review}`)
    }
    async function open(directoryId: string, directoryPath: string, name: string) {
      const source = await read('inspect', directoryPath, name) as ImageSource
      return { source, saved: db.annotations({ projectId: project.id, directoryId, directoryPath, name }, source) }
    }
    const assign = (id: string, folder: string) => db.update(project.id, { directories: [{ id, path: folder, access: 'read' }] })

    for (const [revision, name] of ['a.png', 'b.png'].entries()) {
      const { source } = await open('one', photos, name)
      db.saveAnnotations({ projectId: project.id, directoryId: 'one', directoryPath: photos, name }, source,
        { revision, fingerprint: source.fingerprint, classes, boxes: box(name) })
    }
    const labeled = ['a.png reviewed', 'b.png reviewed', 'c.png unreviewed']
    assert.deepEqual(await list('one', photos), labeled)

    // Removed and added again: a new directory id.
    assign('two', photos)
    assert.deepEqual(await list('two', photos), labeled)
    assert.deepEqual((await open('two', photos, 'a.png')).saved.boxes, box('a.png'))

    // The folder moved, so its path is new as well.
    const moved = path.join(fixture, 'moved')
    await rename(photos, moved)
    assign('three', moved)
    assert.deepEqual(await list('three', moved), labeled)

    // A renamed image asks for a check, which opening it settles.
    await rename(path.join(moved, 'a.png'), path.join(moved, 'z.png'))
    assert.deepEqual((await list('three', moved)).map((entry) => entry.split(' ')[0]), ['b.png', 'c.png', 'z.png'])
    assert.deepEqual((await open('three', moved, 'z.png')).saved.boxes, box('a.png'))
    const renamed = ['b.png reviewed', 'c.png unreviewed', 'z.png reviewed']
    assert.deepEqual(await list('three', moved), renamed)

    // A copy has new files, so labels come back by content when an image is opened. The originals keep theirs.
    const copy = path.join(fixture, 'copy')
    await cp(moved, copy, { recursive: true })
    assign('four', copy)
    assert.deepEqual(await list('four', copy), ['b.png unreviewed', 'c.png unreviewed', 'z.png unreviewed'])
    assert.deepEqual((await open('four', copy, 'z.png')).saved.boxes, box('a.png'))
    assert.equal((await open('four', copy, 'c.png')).saved.reviewed, false)
    assign('five', moved)
    assert.deepEqual(await list('five', moved), renamed)

    // Labels of a folder that is still assigned stay with it.
    db.update(project.id, { directories: [{ id: 'five', path: moved, access: 'read' }, { id: 'six', path: copy, access: 'read' }] })
    assert.equal((await open('six', copy, 'b.png')).saved.reviewed, false)
    assert.deepEqual(await list('five', moved), renamed)
  } finally {
    db.close()
    await rm(fixture, { recursive: true, force: true })
  }
})

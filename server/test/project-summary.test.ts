import assert from 'node:assert/strict'
import { mkdtemp, mkdir, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { projectSummary } from '../src/ProjectSummary.ts'

async function fixture(run: (db: ProjectRepository, folder: (name: string) => string) => Promise<void>) {
  const root = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-summary-')))
  const db = new ProjectRepository(path.join(root, 'projects.sqlite'))
  try {
    await run(db, (name) => path.join(root, name))
  } finally {
    db.close()
    await rm(root, { recursive: true, force: true })
  }
}

const listing = { total: 5, reviewed: 2, needsCheck: 1, images: [], moved: [[1, 'other.jpg']] }

test('counts remembered readable folders and reports the others as unknown', () => fixture(async (db, folder) => {
  for (const name of ['known', 'forgotten', 'gone', 'failing', 'elsewhere', 'out']) await mkdir(folder(name))
  await symlink(folder('known'), folder('link'))
  const project = db.create({
    name: 'Summary', modelIds: [],
    directories: [
      { id: 'known', path: folder('known'), access: 'read' },
      { id: 'forgotten', path: folder('forgotten'), access: 'both' },
      { id: 'gone', path: folder('gone'), access: 'read' },
      { id: 'failing', path: folder('failing'), access: 'read' },
      { id: 'link', path: folder('link'), access: 'read' },
      { id: 'out', path: folder('out'), access: 'write' },
    ],
  })
  const remember = (directoryId: string, directoryPath: string, root = directoryPath) =>
    db.rememberFolder({ projectId: project.id, directoryId, directoryPath }, root)
  remember('known', folder('known'))
  remember('gone', folder('gone'))
  remember('failing', folder('failing'))
  remember('link', folder('link'), folder('known'))
  await rm(folder('gone'), { recursive: true })
  // The link was pointed somewhere else after the folder was confirmed.
  await rm(folder('link'))
  await symlink(folder('elsewhere'), folder('link'))

  const listed: string[] = []
  const summary = await projectSummary(db, project.id, async (root) => {
    listed.push(root)
    if (root === folder('failing')) throw new Error('unreadable')
    return listing
  })
  assert.deepEqual(listed, [folder('known'), folder('failing')])
  const unknown = (directoryId: string) => ({ directoryId, images: null, reviewed: null, needsCheck: null })
  assert.deepEqual(summary, {
    classes: 0, labeledImages: 0, emptyImages: 0, boxes: 0,
    folders: [
      { directoryId: 'known', images: 5, reviewed: 2, needsCheck: 1 },
      unknown('forgotten'), unknown('gone'), unknown('failing'), unknown('link'),
    ],
  })
}))

test('counts saved labels, passes reviews to the listing and changes nothing', () => fixture(async (db, folder) => {
  await mkdir(folder('photos'))
  const project = db.create({ name: 'Labels', modelIds: [], directories: [{ id: 'photos', path: folder('photos'), access: 'read' }] })
  const identity = { projectId: project.id, directoryId: 'photos', directoryPath: folder('photos') }
  const source = { fingerprint: 'a'.repeat(64), sourceRevision: '1:2:3:4:5', width: 10, height: 10 }
  db.saveAnnotations({ ...identity, name: 'a.jpg' }, source, {
    revision: 0, fingerprint: source.fingerprint, classes: [{ id: 'leaf', name: 'Leaf', color: '#00ff00' }],
    boxes: [{ id: 'one', classId: 'leaf', x: 0, y: 0, width: 0.5, height: 0.5 }],
  })
  db.rememberFolder(identity, folder('photos'))
  const before = db.imageReviews(identity)

  const summary = await projectSummary(db, project.id, async (_root, reviews) => {
    assert.deepEqual(reviews, before)
    return listing
  })
  assert.deepEqual([summary.classes, summary.labeledImages, summary.emptyImages, summary.boxes], [1, 1, 0, 1])
  assert.deepEqual(db.imageReviews(identity), before)

  // A reply without counts is unknown, not zero.
  const broken = await projectSummary(db, project.id, async () => ({ total: 3 }))
  assert.equal(broken.folders[0].images, null)
  await assert.rejects(projectSummary(db, 'missing', async () => listing), { status: 404 })
}))

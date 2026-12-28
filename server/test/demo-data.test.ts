import assert from 'node:assert/strict'
import { existsSync, lstatSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { createDemo } from '../scripts/demo-data.ts'
import { loadConfig } from '../src/config.ts'
import { pythonCandidates } from '../src/process.ts'
import { projectImages } from '../src/ProjectImages.ts'
import { ProjectRepository } from '../src/ProjectRepository.ts'
import { projectSummary } from '../src/ProjectSummary.ts'

const repository = path.join(import.meta.dirname, '..', '..')

test('makes demo data that can be counted and trained on', {
  skip: !existsSync(pythonCandidates(repository, process.platform)[0].file) && 'Requires the workspace Python environment with Pillow',
}, async () => {
  const base = await realpath(await mkdtemp(path.join(tmpdir(), 'scope-demo-')))
  try {
    const root = path.join(base, 'demo')
    assert.equal(await createDemo(root), true)
    assert.equal(await createDemo(root), false)
    // Copied, not linked: the demo app can rename and remove models.
    assert.equal(lstatSync(path.join(root, 'models')).isSymbolicLink(), false)

    const db = new ProjectRepository(loadConfig({ SCOPE_ROOT: root }).database)
    try {
      const read = projectImages(root)
      const summary = (name: string) => projectSummary(db, db.list().find((entry) => entry.name === name)!.id,
        (folder, reviews) => read('list', folder, '0', 'read', '', { reviews }))
      const { boxes, ...shapes } = await summary('Demo shapes')
      assert.ok(boxes > 60)
      assert.deepEqual(shapes, { classes: 3, labeledImages: 58, emptyImages: 2, folders: [
        { directoryId: 'demo-photos', images: 75, reviewed: 60, needsCheck: 0 },
      ] })
      assert.equal((await summary('Demo unlabeled')).folders[0].images, 12)
      const [dataset] = db.exports(db.list().find((entry) => entry.name === 'Demo shapes')!.id)
      assert.equal(dataset.present, true)
      assert.ok(dataset.counts.train!.images > 30 && dataset.counts.val!.images > 5)
    } finally {
      db.close()
    }

    const other = path.join(base, 'other')
    await mkdir(other)
    writeFileSync(path.join(other, 'keep.txt'), '')
    await assert.rejects(createDemo(other, { reset: true }), /not a demo folder/)
    assert.ok(existsSync(path.join(other, 'keep.txt')))
  } finally {
    await rm(base, { recursive: true, force: true })
  }
})

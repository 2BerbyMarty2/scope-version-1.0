import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { test } from 'node:test'
import { presetWorkflow } from '@scope/shared/workflowSchema'
import { ProjectRepository } from '../src/ProjectRepository.ts'

test('projects survive reopening SQLite and browser imports preserve existing records', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-projects-'))
  const filename = join(directory, 'projects.sqlite')
  let db = new ProjectRepository(filename)
  try {
    const sample = db.list()[0]
    const changedSample = { ...sample, description: 'Old browser edit' }
    const browser = {
      ...sample, id: 'browser-project', name: 'Browser project',
      defaultImageDirectoryId: sample.directories[0].id,
    }
    assert.deepEqual(db.importProjects([changedSample, browser]), { imported: 2, skipped: [] })
    assert.deepEqual(db.importProjects([changedSample, browser]), { imported: 0, skipped: [sample.name, browser.name] })
    assert.throws(() => db.importProjects([{ ...browser, id: 'new-record', name: 'New' }, { id: 'invalid' }]), { status: 400 })
    assert.equal(db.list().some((project) => project.id === 'new-record'), false)
    assert.throws(() => db.create({ name: browser.name.toUpperCase(), modelIds: [], directories: [] }), { status: 409 })
    const project = db.create({ name: 'Notebook', modelIds: ['leaf-detection-v1'], directories: [], purpose: 'Explore', tags: ['leaf'] })
    db.close()
    db = new ProjectRepository(filename)
    assert.deepEqual(db.list().find((item) => item.id === project.id), project)
    assert.equal(db.list().find((item) => item.id === browser.id)?.defaultImageDirectoryId, browser.defaultImageDirectoryId)
    assert.equal(db.update(browser.id, { directories: [] }).defaultImageDirectoryId, undefined)
    db.remove(project.id)
    assert.equal(db.list().some((item) => item.id === project.id), false)
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('annotation records isolate images and reject stale changes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-labels-'))
  const filename = join(directory, 'projects.sqlite')
  let db = new ProjectRepository(filename)
  try {
    const project = db.create({
      name: 'Labels', modelIds: [], directories: [
        { id: 'leaf-set', path: '/leaf-images', access: 'read' },
        { id: 'second-set', path: '/more-images', access: 'read' },
      ],
    })
    const first = { projectId: project.id, directoryId: 'leaf-set', directoryPath: '/leaf-images', name: 'leaf.png' }
    const second = { ...first, directoryId: 'second-set', directoryPath: '/more-images' }
    const source = { fingerprint: 'a'.repeat(64), sourceRevision: 'stable', width: 600, height: 400 }
    const classes = [{ id: 'leaf', name: 'Leaf', color: '#00805a' }]
    const boxes = [{ id: 'box', classId: 'leaf', x: 0.1, y: 0.2, width: 0.3, height: 0.4 }]
    assert.equal(db.annotations(first, source).reviewed, false)
    assert.deepEqual(db.saveAnnotations(first, source, { revision: 0, fingerprint: source.fingerprint, classes, boxes }), { revision: 1 })
    assert.throws(() => db.saveAnnotations(first, source, { revision: 0, fingerprint: source.fingerprint, classes, boxes: [] }), { status: 409 })
    assert.throws(() => db.saveAnnotations(second, source, { revision: 1, fingerprint: source.fingerprint, classes: [], boxes: [] }), { status: 409 })
    db.saveAnnotations(second, source, { revision: 1, fingerprint: source.fingerprint, classes, boxes: [], reviewed: false })
    assert.equal(db.annotations(second, source).reviewed, false)
    db.saveAnnotations(second, source, { revision: 2, fingerprint: source.fingerprint, classes, boxes: [] })
    db.close()
    db = new ProjectRepository(filename)
    assert.deepEqual(db.annotations(first, source).boxes, boxes)
    assert.deepEqual(db.annotations(second, source).boxes, [])
    assert.equal(db.annotations(second, source).reviewed, true)
    assert.deepEqual(db.imageReviews(first), [{ id: 1, name: 'leaf.png', revision: 'stable', empty: false, detached: false }])
    assert.deepEqual(db.imageReviews(second), [{ id: 2, name: 'leaf.png', revision: 'stable', empty: true, detached: false }])
    const replaced = db.annotations(first, { ...source, fingerprint: 'b'.repeat(64) })
    assert.equal(replaced.sourceChanged, true)
    assert.equal(replaced.reviewed, false)
    assert.deepEqual(replaced.boxes, [])
    db.update(project.id, { directories: [] })
    assert.throws(() => db.annotations(first, source), { status: 403 })
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('version 1 projects migrate with a recoverable backup', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-migration-'))
  const filename = join(directory, 'projects.sqlite')
  try {
    const legacy = new DatabaseSync(filename)
    const saved = { id: 'existing', name: 'Existing project', createdAt: '2026-12-28', modelIds: [], directories: [] }
    legacy.exec(`CREATE TABLE projects (id TEXT PRIMARY KEY, name_key TEXT UNIQUE NOT NULL, record TEXT NOT NULL);
      PRAGMA user_version = 1;`)
    legacy.prepare('INSERT INTO projects VALUES (?, ?, ?)').run(saved.id, saved.name.toLowerCase(), JSON.stringify(saved))
    legacy.close()
    const repository = new ProjectRepository(filename)
    try {
      assert.deepEqual(repository.list(), [saved])
      assert.equal((await readdir(directory)).filter((entry) => entry.endsWith('.bak')).length, 1)
    } finally {
      repository.close()
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test('recipes keep every version, refuse stale saves and belong to one project', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-recipes-'))
  const filename = join(directory, 'projects.sqlite')
  let db = new ProjectRepository(filename)
  try {
    const [project, other] = db.list()
    const blur = { op: 'gaussian_blur', enabled: false, params: { ksize: 5, sigma_x: 0 } }
    const gray = { op: 'grayscale', enabled: true, params: {} }
    const recipe = db.createRecipe(project.id, { name: ' Outdoor ', steps: [blur, gray] })
    assert.deepEqual({ ...recipe, id: '' }, { id: '', name: 'Outdoor', revision: 1, steps: [blur, gray] })
    assert.throws(() => db.createRecipe(project.id, { name: 'OUTDOOR', steps: [gray] }), { status: 409 })
    assert.throws(() => db.createRecipe('gone', { name: 'New', steps: [gray] }), { status: 404 })
    for (const input of [null, { name: '', steps: [gray] }, { name: 'New', steps: [] }, { name: 'New', steps: [{ ...gray, op: 'nope' }] }]) {
      assert.throws(() => db.createRecipe(project.id, input), { status: 400 })
    }
    assert.equal(db.createRecipe(other.id, { name: 'Outdoor', steps: [gray] }).revision, 1)
    assert.throws(() => db.updateRecipe(other.id, recipe.id, { name: 'Taken over' }), { status: 404 })
    assert.throws(() => db.removeRecipe(other.id, recipe.id), { status: 404 })

    assert.equal(db.updateRecipe(project.id, recipe.id, { revision: 1, steps: [gray, blur] }).revision, 2)
    assert.throws(() => db.updateRecipe(project.id, recipe.id, { revision: 1, steps: [gray] }), { status: 409 })
    assert.equal(db.updateRecipe(project.id, recipe.id, { name: 'Sunny' }).revision, 2)
    db.close()

    const raw = new DatabaseSync(filename)
    const versions = raw.prepare('SELECT revision, steps FROM recipe_revisions WHERE recipe_id = ? ORDER BY revision').all(recipe.id)
    assert.deepEqual(versions.map((row) => [row.revision, JSON.parse(String(row.steps))]), [[1, [blur, gray]], [2, [gray, blur]]])
    raw.close()

    db = new ProjectRepository(filename)
    assert.deepEqual(db.recipes(project.id), [{ id: recipe.id, name: 'Sunny', revision: 2, steps: [gray, blur] }])
    db.removeRecipe(project.id, recipe.id)
    assert.deepEqual(db.recipes(project.id), [])
    db.remove(other.id)
    assert.deepEqual(db.recipes(other.id), [])
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('version 3 databases gain recipes and keep their annotations', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-migration-'))
  const filename = join(directory, 'projects.sqlite')
  let db = new ProjectRepository(filename)
  try {
    const project = db.create({ name: 'Labels', modelIds: [], directories: [{ id: 'd', path: '/images', access: 'read' }] })
    const identity = { projectId: project.id, directoryId: 'd', directoryPath: '/images', name: 'a.png' }
    const source = { fingerprint: 'a'.repeat(64), sourceRevision: 'stable', width: 6, height: 4 }
    db.saveAnnotations(identity, source, { revision: 0, fingerprint: source.fingerprint, classes: [], boxes: [] })
    db.close()
    const old = new DatabaseSync(filename)
    old.exec('DROP TABLE workspace; DROP TABLE graphs; DROP TABLE folder_grants; DROP TABLE runs; DROP TABLE exports; DROP TABLE recipe_revisions; DROP TABLE recipes; PRAGMA user_version = 3')
    old.close()
    db = new ProjectRepository(filename)
    assert.equal(db.annotations(identity, source).reviewed, true)
    assert.equal(db.createRecipe(project.id, { name: 'Gray', steps: [{ op: 'grayscale', enabled: true, params: {} }] }).revision, 1)
    assert.equal((await readdir(directory)).filter((entry) => entry.includes('.v3-')).length, 1)
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('a remembered folder is forgotten when it is no longer read under the same path', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-grants-'))
  const db = new ProjectRepository(join(directory, 'projects.sqlite'))
  try {
    const assigned = { id: 'd', path: '/images', access: 'read' as const }
    const project = db.create({ name: 'Grants', modelIds: [], directories: [assigned] })
    const identity = { projectId: project.id, directoryId: 'd', directoryPath: '/images' }
    db.rememberFolder(identity, '/real/images')
    assert.deepEqual(db.rememberedFolder(project.id, 'd'), { path: '/images', root: '/real/images' })
    db.update(project.id, { directories: [{ ...assigned, access: 'write' }] })
    assert.deepEqual(db.rememberedFolders(project.id), [])
    assert.throws(() => db.rememberFolder(identity, '/real/images'), { status: 403 })
    db.update(project.id, { directories: [assigned] })
    db.rememberFolder(identity, '/real/images')
    db.update(project.id, { directories: [] })
    assert.equal(db.rememberedFolder(project.id, 'd'), undefined)
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('a graph is saved per project and a stale save is refused', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-graph-'))
  const db = new ProjectRepository(join(directory, 'projects.sqlite'))
  try {
    const project = db.create({ name: 'Graphs', modelIds: [], directories: [] })
    const content = { flows: [{ id: 'f', name: 'Main', nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } }], activeFlowId: 'f' }
    assert.deepEqual(db.graph(project.id), { revision: 0, content: null })
    assert.deepEqual(db.saveGraph(project.id, { revision: 0, content }), { revision: 1 })
    assert.throws(() => db.saveGraph(project.id, { revision: 0, content }), { status: 409 })
    assert.throws(() => db.saveGraph(project.id, { revision: 1, content: { ...content, activeFlowId: 'x' } }), { status: 400 })
    assert.deepEqual(db.graph(project.id), { revision: 1, content })
    assert.deepEqual(db.labelCounts(project.id), { classes: 0, labeledImages: 0, emptyImages: 0, boxes: 0 })
    db.remove(project.id)
    assert.equal(db.graph(project.id).revision, 0)
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

test('project workflows and output defaults persist and survive partial edits', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'scope-workflow-'))
  const filename = join(directory, 'projects.sqlite')
  let db = new ProjectRepository(filename)
  try {
    const wf = presetWorkflow('process-and-label')
    const defaults = {
      folderName: 'tea-leaves', layout: 'flat' as const, pattern: 'leaf_{index:04}',
      startIndex: 1, padding: 4, content: 'both' as const,
    }
    const created = db.create({ name: 'Workflow project', modelIds: [], directories: [], workflow: wf, outputDefaults: defaults })
    assert.deepEqual(created.workflow, wf)
    assert.deepEqual(created.outputDefaults, defaults)

    // Unrelated partial update must preserve workflow and outputDefaults.
    const renamed = db.update(created.id, { description: 'Keep my workflow' })
    assert.deepEqual(renamed.workflow, wf)
    assert.deepEqual(renamed.outputDefaults, defaults)

    // Invalid workflow is rejected.
    assert.throws(() => db.update(created.id, {
      workflow: { ...wf, startTab: 'training' },
    }), { status: 400 })

    // Reopen SQLite and verify isolation from a second project.
    const other = db.create({ name: 'Legacy project', modelIds: [], directories: [] })
    assert.equal(other.workflow, undefined)
    db.close()
    db = new ProjectRepository(filename)
    assert.deepEqual(db.list().find((p) => p.id === created.id)?.workflow, wf)
    assert.deepEqual(db.list().find((p) => p.id === created.id)?.outputDefaults, defaults)
    assert.equal(db.list().find((p) => p.id === other.id)?.workflow, undefined)
  } finally {
    db.close()
    await rm(directory, { recursive: true, force: true })
  }
})

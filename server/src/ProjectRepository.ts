import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { isDeepStrictEqual } from 'node:util'
import { projectFields, projectRecord, type ProjectInput } from '@scope/shared/projectSchema'
import { seedProjects } from './sampleProjects.ts'
import { annotationSave, type ImageAnnotations, type ImageIdentity, type ImageSource } from '@scope/shared/annotationSchema'
import { parseSteps } from '@scope/shared/preprocessSteps'
import { graphSave, type SavedGraph } from '@scope/shared/graphSchema'
import type { SavedExport } from '@scope/shared/datasetSchema'
import type { RunRecord } from '@scope/shared/trainingSchema'
import {
  BUNDLE_VERSION, projectBundleSchema, type BundleAction, type BundleImportReply, type BundlePreview, type ProjectBundle,
} from '@scope/shared/projectBundleSchema'
import type { Recipe } from '@scope/shared/recipe'
import type { Project } from '@scope/shared/types'

export class ProjectError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

function validate(project: unknown): Project {
  const result = projectRecord.safeParse(project)
  if (!result.success) throw new ProjectError(400, 'Check the project name, metadata and directory assignments.')
  const { defaultImageDirectoryId, workflow, outputDefaults, ...fields } = result.data
  if (fields.directories.some((entry, index) => fields.directories.findIndex((d) => d.id === entry.id) !== index)) {
    throw new ProjectError(400, 'Each directory assignment needs a distinct ID.')
  }
  const clean: Project = { ...fields }
  if (fields.directories.some((d) => d.id === defaultImageDirectoryId && d.access !== 'write')) {
    clean.defaultImageDirectoryId = defaultImageDirectoryId!
  }
  if (workflow) clean.workflow = workflow
  if (outputDefaults) clean.outputDefaults = outputDefaults
  return clean
}

function recipeName(value: unknown) {
  const name = typeof value === 'string' ? value.trim() : ''
  if (!name || name.length > 60) throw new ProjectError(400, 'Give the recipe a name of up to 60 characters.')
  return name
}

function recipeSteps(value: unknown) {
  const steps = parseSteps(value)
  if (!steps?.length) throw new ProjectError(400, 'Check the preprocessing steps and their settings.')
  return JSON.stringify(steps)
}

// Checked before anything is written.
function readBundle(input: unknown): ProjectBundle {
  const version = Object(input).schemaVersion
  if (typeof version === 'number' && version > BUNDLE_VERSION) {
    throw new ProjectError(400, 'This project file was made by a newer version of S.C.O.P.E.')
  }
  const result = projectBundleSchema.safeParse(input)
  if (result.success) return result.data
  const where = result.error.issues[0]?.path.join('.')
  throw new ProjectError(400, `This is not a valid project file${where ? ` (check "${where}")` : ''}.`)
}

export const SCHEMA_VERSION = 9

export class ProjectRepository {
  private db: DatabaseSync

  // With create: false a missing or empty database is an error, never filled with a new one.
  // workspaceId is given to a database that has none yet.
  constructor(file: string, options: { create?: boolean; workspaceId?: string } = {}) {
    const create = options.create ?? true
    const gone = () => new ProjectError(503, 'The project database is missing. Open the app to choose what to do.')
    if (!create && !statSync(file, { throwIfNoEntry: false })?.size) throw gone()
    if (create) mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    this.db = new DatabaseSync(file)
    try {
      this.migrate(file, create, options.workspaceId, gone)
    } catch (error) {
      this.db.close()
      throw error
    }
  }

  private migrate(file: string, create: boolean, workspaceId: string | undefined, gone: () => Error) {
    this.db.exec('PRAGMA busy_timeout = 3000; PRAGMA foreign_keys = ON')
    const previousVersion = Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
    if (previousVersion > 0 && previousVersion < SCHEMA_VERSION) {
      this.db.prepare('VACUUM INTO ?').run(file + '.v' + previousVersion + '-' + randomUUID() + '.bak')
    }
    this.transaction(() => {
      const version = Number(this.db.prepare('PRAGMA user_version').get()?.user_version)
      if (version > SCHEMA_VERSION) throw new ProjectError(503, 'This database requires a different version of S.C.O.P.E.')
      if (version === 0) {
        if (!create) throw gone()
        this.db.exec('CREATE TABLE projects (id TEXT PRIMARY KEY, name_key TEXT UNIQUE NOT NULL, record TEXT NOT NULL)')
        for (const sample of seedProjects) this.write(validate(sample))
      }
      if (version < 2) {
        this.db.exec(`
          CREATE TABLE annotation_classes (
            project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
            revision INTEGER NOT NULL, classes TEXT NOT NULL
          );
          CREATE TABLE image_annotations (
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            directory_id TEXT NOT NULL, directory_path TEXT NOT NULL, name TEXT NOT NULL,
            fingerprint TEXT NOT NULL, width INTEGER NOT NULL, height INTEGER NOT NULL,
            boxes TEXT NOT NULL,
            PRIMARY KEY (project_id, directory_id, directory_path, name)
          );
        `)
      }
      if (version < 3) this.db.exec('ALTER TABLE image_annotations ADD COLUMN source_revision TEXT')
      if (version < 4) {
        // Every saved revision is kept, so an export can refer to the exact steps it used.
        this.db.exec(`
          CREATE TABLE recipes (
            id TEXT PRIMARY KEY,
            project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            name TEXT NOT NULL, name_key TEXT NOT NULL, revision INTEGER NOT NULL,
            UNIQUE (project_id, name_key)
          );
          CREATE TABLE recipe_revisions (
            recipe_id TEXT NOT NULL REFERENCES recipes(id) ON DELETE CASCADE,
            revision INTEGER NOT NULL, steps TEXT NOT NULL, saved_at TEXT NOT NULL,
            PRIMARY KEY (recipe_id, revision)
          );
        `)
      }
      if (version < 5) {
        this.db.exec(`CREATE TABLE exports (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          path TEXT UNIQUE NOT NULL, record TEXT NOT NULL
        )`)
      }
      if (version < 6) {
        this.db.exec(`CREATE TABLE runs (
          id TEXT PRIMARY KEY,
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          record TEXT NOT NULL
        )`)
      }
      if (version < 7) {
        // Folders confirmed in the system picker, so they can be read again without it.
        this.db.exec(`CREATE TABLE folder_grants (
          project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          directory_id TEXT NOT NULL, directory_path TEXT NOT NULL, root TEXT NOT NULL,
          PRIMARY KEY (project_id, directory_id)
        )`)
      }
      if (version < 8) {
        this.db.exec(`CREATE TABLE graphs (
          project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
          revision INTEGER NOT NULL, content TEXT NOT NULL
        )`)
      }
      if (version < 9) {
        // Tells this database apart from another workspace's. It travels with backups.
        this.db.exec(`CREATE TABLE workspace (
          singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
          id TEXT NOT NULL, created_at TEXT NOT NULL
        )`)
        this.db.prepare('INSERT INTO workspace (singleton, id, created_at) VALUES (1, ?, ?)')
          .run(workspaceId ?? randomUUID(), new Date().toISOString())
      }
      if (version < SCHEMA_VERSION) this.db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
    })
  }

  close() {
    this.db.close()
  }

  workspaceId(): string {
    return String(this.db.prepare('SELECT id FROM workspace').get()?.id)
  }

  list(): Project[] {
    return this.db.prepare('SELECT record FROM projects ORDER BY rowid').all().map((row) => JSON.parse(String(row.record)))
  }

  private transaction<T>(callback: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const result = callback()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }

  private write(project: Project) {
    const key = project.name.toLowerCase()
    const other = this.db.prepare('SELECT id FROM projects WHERE name_key = ?').get(key)
    if (other && other.id !== project.id) throw new ProjectError(409, 'A project with this name already exists.')
    this.db.prepare(`INSERT INTO projects (id, name_key, record) VALUES (?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name_key = excluded.name_key, record = excluded.record`)
      .run(project.id, key, JSON.stringify(project))
    // Unassigning a folder, changing its path or taking away reading also forgets it. There is no
    // table yet while an old database is being filled.
    if (this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'folder_grants'").get()) {
      for (const row of this.db.prepare('SELECT directory_id, directory_path FROM folder_grants WHERE project_id = ?').all(project.id)) {
        if (!project.directories.some((d) => d.id === row.directory_id && d.path === row.directory_path && d.access !== 'write')) {
          this.forgetFolder(project.id, String(row.directory_id))
        }
      }
    }
    return project
  }

  create(input: unknown) {
    const parsed = projectFields.safeParse(input)
    if (!parsed.success) throw new ProjectError(400, 'Check the project name, metadata and directory assignments.')
    return this.transaction(() => this.write(validate({ ...parsed.data, id: randomUUID(), createdAt: new Date().toISOString() })))
  }

  update(id: string, changes: unknown) {
    const parsed = projectFields.partial().strict().safeParse(changes)
    if (!parsed.success) throw new ProjectError(400, 'Check the project changes before saving.')
    return this.transaction(() => {
      const row = this.db.prepare('SELECT record FROM projects WHERE id = ?').get(id)
      if (!row) throw new ProjectError(404, 'This project no longer exists.')
      const current: Project = JSON.parse(String(row.record))
      const patch: Partial<ProjectInput> = parsed.data
      return this.write(validate({ ...current, ...patch }))
    })
  }

  remove(id: string) {
    const result = this.db.prepare('DELETE FROM projects WHERE id = ?').run(id)
    if (result.changes === 0) throw new ProjectError(404, 'This project no longer exists.')
  }

  private verifyImageDirectory(identity: Omit<ImageIdentity, 'name'>): Project {
    const row = this.db.prepare('SELECT record FROM projects WHERE id = ?').get(identity.projectId)
    const project: Project | undefined = row && JSON.parse(String(row.record))
    if (!project?.directories.some((directory) => directory.id === identity.directoryId &&
      directory.path === identity.directoryPath && directory.access !== 'write')) {
      throw new ProjectError(403, 'This folder is no longer assigned for reading in the project.')
    }
    return project
  }

  // `root` is where the picker said the assigned path leads.
  rememberFolder(identity: Omit<ImageIdentity, 'name'>, root: string) {
    this.transaction(() => {
      this.verifyImageDirectory(identity)
      this.db.prepare('INSERT OR REPLACE INTO folder_grants (project_id, directory_id, directory_path, root) VALUES (?, ?, ?, ?)')
        .run(identity.projectId, identity.directoryId, identity.directoryPath, root)
    })
  }

  // Only while the folder is still assigned for reading under the same path.
  rememberedFolder(projectId: string, directoryId: string): { path: string; root: string } | undefined {
    const row = this.db.prepare('SELECT directory_path, root FROM folder_grants WHERE project_id = ? AND directory_id = ?')
      .get(projectId, directoryId)
    if (!row) return
    const identity = { projectId, directoryId, directoryPath: String(row.directory_path) }
    this.verifyImageDirectory(identity)
    return { path: identity.directoryPath, root: String(row.root) }
  }

  rememberedFolders(projectId: string): string[] {
    return this.db.prepare('SELECT directory_id FROM folder_grants WHERE project_id = ?').all(projectId)
      .map((row) => String(row.directory_id))
  }

  forgetFolder(projectId: string, directoryId: string) {
    this.db.prepare('DELETE FROM folder_grants WHERE project_id = ? AND directory_id = ?').run(projectId, directoryId)
  }

  // The folder's own reviews, plus detached ones: labels saved for a directory that is no longer
  // assigned under that id and path. The listing matches those to files (see reconnect).
  imageReviews(identity: Omit<ImageIdentity, 'name'>) {
    const project = this.verifyImageDirectory(identity)
    return this.db.prepare(`SELECT rowid AS id, directory_id, directory_path, name, source_revision, boxes = '[]' AS empty
      FROM image_annotations WHERE project_id = ? ORDER BY rowid`)
      .all(identity.projectId)
      .map((row) => ({
        id: Number(row.id), name: String(row.name), revision: row.source_revision, empty: !!row.empty,
        own: row.directory_id === identity.directoryId && row.directory_path === identity.directoryPath,
        detached: !project.directories.some((d) => d.id === row.directory_id && d.path === row.directory_path),
      }))
      .filter((review) => review.own || review.detached)
      .map(({ own: _, ...review }) => review)
  }

  // The saved labels of some of a project's folders, read together so an export sees one moment.
  // `source` is the folder's place in the list.
  dataset(projectId: string, folders: Omit<ImageIdentity, 'name' | 'projectId'>[]) {
    return this.transaction(() => {
      const projects = folders.map((folder) => this.verifyImageDirectory({ projectId, ...folder }))
      const saved = this.db.prepare('SELECT revision, classes FROM annotation_classes WHERE project_id = ?').get(projectId)
      const rows = this.db.prepare(`SELECT name, fingerprint, source_revision, boxes FROM image_annotations
        WHERE project_id = ? AND directory_id = ? AND directory_path = ? ORDER BY name`)
      return {
        project: { id: projectId, name: projects[0].name },
        revision: Number(saved?.revision ?? 0),
        classes: (saved ? JSON.parse(String(saved.classes)) : []) as ImageAnnotations['classes'],
        images: folders.flatMap(({ directoryId, directoryPath }, source) => rows.all(projectId, directoryId, directoryPath).map((row) => ({
          source, name: String(row.name), fingerprint: String(row.fingerprint), revision: row.source_revision,
          boxes: JSON.parse(String(row.boxes)) as ImageAnnotations['boxes'],
        }))),
      }
    })
  }

  graph(projectId: string): SavedGraph {
    const row = this.db.prepare('SELECT revision, content FROM graphs WHERE project_id = ?').get(projectId)
    return row ? { revision: Number(row.revision), content: JSON.parse(String(row.content)) } : { revision: 0, content: null }
  }

  saveGraph(projectId: string, input: unknown): { revision: number } {
    const parsed = graphSave.safeParse(input)
    if (!parsed.success) throw new ProjectError(400, 'This graph could not be saved. Check flow names and size.')
    return this.transaction(() => {
      if (!this.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new ProjectError(404, 'This project no longer exists.')
      if (this.graph(projectId).revision !== parsed.data.revision) {
        throw new ProjectError(409, 'This graph was changed somewhere else. Reload it before editing.')
      }
      const revision = parsed.data.revision + 1
      this.db.prepare('INSERT OR REPLACE INTO graphs (project_id, revision, content) VALUES (?, ?, ?)')
        .run(projectId, revision, JSON.stringify(parsed.data.content))
      return { revision }
    })
  }

  classNames(projectId: string): string[] {
    const saved = this.db.prepare('SELECT classes FROM annotation_classes WHERE project_id = ?').get(projectId)
    return saved ? (JSON.parse(String(saved.classes)) as ImageAnnotations['classes']).map((entry) => entry.name) : []
  }

  // Counts of the saved labels, for the dashboard.
  labelCounts(projectId: string) {
    // Only folders still assigned for reading: detached and copied-from labels would count twice.
    const read = this.db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(boxes = '[]'), 0) AS empty,
      COALESCE(SUM(json_array_length(boxes)), 0) AS boxes FROM image_annotations
      WHERE project_id = ? AND directory_id = ? AND directory_path = ?`)
    const images = { total: 0, empty: 0, boxes: 0 }
    for (const directory of this.list().find((project) => project.id === projectId)?.directories ?? []) {
      if (directory.access === 'write') continue
      const row = read.get(projectId, directory.id, directory.path)!
      images.total += Number(row.total)
      images.empty += Number(row.empty)
      images.boxes += Number(row.boxes)
    }
    return {
      classes: this.classNames(projectId).length,
      labeledImages: Number(images.total) - Number(images.empty),
      emptyImages: Number(images.empty),
      boxes: Number(images.boxes),
    }
  }

  // Newest first. The files belong to the user, so each is looked up again.
  exports(projectId: string): SavedExport[] {
    return this.db.prepare('SELECT record FROM exports WHERE project_id = ? ORDER BY rowid DESC').all(projectId).map((row) => {
      const record: Omit<SavedExport, 'present'> = JSON.parse(String(row.record))
      return { ...record, present: existsSync(join(record.path, 'manifest.json')) }
    })
  }

  // A version number is used again after its folder was deleted, so the new export takes the old one's place.
  recordExport(projectId: string, fields: Omit<SavedExport, 'id' | 'createdAt' | 'present'>) {
    const record = { ...fields, id: randomUUID(), createdAt: new Date().toISOString() }
    this.db.prepare('INSERT OR REPLACE INTO exports (id, project_id, path, record) VALUES (?, ?, ?, ?)')
      .run(record.id, projectId, record.path, JSON.stringify(record))
  }

  // Records datasets found on disk. One whose folder was moved keeps its id, which training runs refer to.
  addFoundExports(projectId: string, directoryId: string, directoryPath: string, found: Omit<SavedExport, 'id' | 'present'>[]) {
    const project = this.list().find((entry) => entry.id === projectId)
    if (!project?.directories.some((d) => d.id === directoryId && d.path === directoryPath)) {
      throw new ProjectError(403, 'This folder is no longer assigned to the project.')
    }
    const same = (a: Omit<SavedExport, 'id' | 'present'>, b: Omit<SavedExport, 'id' | 'present'>) =>
      Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) < 60 * 60_000 &&
      // Records from before there was a choice of format are YOLO.
      (a.format ?? 'yolo-detect') === (b.format ?? 'yolo-detect') &&
      (['seed', 'split', 'counts', 'classes', 'recipe', 'cutBoxes', 'droppedBoxes'] as const)
        .every((key) => isDeepStrictEqual(a[key], b[key]))
    return this.transaction(() => {
      let added = 0
      for (const entry of found) {
        const records = this.exports(projectId)
        if (records.some((record) => record.path === entry.path && same(record, entry))) continue
        // The closest in time, so two similar exports moved together don't swap records.
        const apart = (record: SavedExport) => Math.abs(Date.parse(record.createdAt) - Date.parse(entry.createdAt))
        const moved = records.filter((record) => !record.present && same(record, entry)).sort((a, b) => apart(a) - apart(b))[0]
        const { present: _, ...record } = moved
          ? { ...moved, name: entry.name, path: entry.path }
          : { ...entry, id: randomUUID(), present: true }
        if (moved) this.db.prepare('DELETE FROM exports WHERE path = ? AND id <> ?').run(entry.path, record.id)
        this.db.prepare('INSERT OR REPLACE INTO exports (id, project_id, path, record) VALUES (?, ?, ?, ?)')
          .run(record.id, projectId, record.path, JSON.stringify(record))
        added++
      }
      return added
    })
  }

  // Forgets the export. The files are not touched.
  removeExport(projectId: string, id: string) {
    const result = this.db.prepare('DELETE FROM exports WHERE id = ? AND project_id = ?').run(id, projectId)
    if (result.changes === 0) throw new ProjectError(404, 'This export is no longer in the list.')
  }

  // Training runs, newest first. What happens during a run is kept in its folder, not here.
  // Ids that projects or past runs still name. A new model must not take one over.
  usedModelIds(): string[] {
    return this.list().flatMap((project) => [...project.modelIds, ...this.runs(project.id).map((run) => run.modelId)])
  }

  runs(projectId: string): RunRecord[] {
    return this.db.prepare('SELECT record FROM runs WHERE project_id = ? ORDER BY rowid DESC').all(projectId)
      .map((row) => JSON.parse(String(row.record)))
  }

  recordRun(projectId: string, record: RunRecord) {
    this.db.prepare('INSERT INTO runs (id, project_id, record) VALUES (?, ?, ?)')
      .run(record.id, projectId, JSON.stringify(record))
  }

  removeRun(projectId: string, id: string) {
    this.db.prepare('DELETE FROM runs WHERE id = ? AND project_id = ?').run(id, projectId)
  }

  // Moves labels to the file they belong to, after the listing recognized it under a new
  // directory assignment, path or name. Labels already saved for the target are kept.
  reconnect(identity: Omit<ImageIdentity, 'name'>, moved: [id: number, name: string][]) {
    if (!moved.length) return
    this.transaction(() => {
      this.verifyImageDirectory(identity)
      const move = this.db.prepare(`UPDATE OR IGNORE image_annotations SET directory_id = ?, directory_path = ?, name = ?
        WHERE rowid = ? AND project_id = ?`)
      for (const [id, name] of moved) move.run(identity.directoryId, identity.directoryPath, name, id, identity.projectId)
    })
  }

  annotations(identity: ImageIdentity, source: ImageSource): ImageAnnotations {
    this.copyDetached(identity, source)
    return this.readAnnotations(identity, source)
  }

  // A folder copied or moved to another disk has new files, so the listing can't recognize them.
  // Identical content does: an image without labels gets a copy of the detached ones.
  private copyDetached(identity: ImageIdentity, source: ImageSource) {
    const project = this.verifyImageDirectory(identity)
    const { projectId, directoryId, directoryPath, name } = identity
    const match = this.db.prepare(`SELECT rowid AS id, directory_id, directory_path FROM image_annotations
      WHERE project_id = ? AND fingerprint = ? ORDER BY name = ? DESC, rowid DESC`)
      .all(projectId, source.fingerprint, name)
      .find((row) => !project.directories.some((d) => d.id === row.directory_id && d.path === row.directory_path))
    if (!match) return
    this.db.prepare(`INSERT OR IGNORE INTO image_annotations
      (project_id, directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision)
      SELECT project_id, ?, ?, ?, fingerprint, width, height, boxes, ? FROM image_annotations WHERE rowid = ?`)
      .run(directoryId, directoryPath, name, source.sourceRevision, match.id)
  }

  private readAnnotations(identity: ImageIdentity, source: ImageSource): ImageAnnotations {
    this.verifyImageDirectory(identity)
    const { projectId, directoryId, directoryPath, name } = identity
    const classes = this.db.prepare('SELECT revision, classes FROM annotation_classes WHERE project_id = ?').get(projectId)
    const image = this.db.prepare(`SELECT fingerprint, boxes, source_revision FROM image_annotations
      WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`).get(projectId, directoryId, directoryPath, name)
    const reviewed = image?.fingerprint === source.fingerprint
    if (reviewed && image.source_revision !== source.sourceRevision) {
      this.db.prepare(`UPDATE image_annotations SET source_revision = ?
        WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ? AND fingerprint = ?`)
        .run(source.sourceRevision, projectId, directoryId, directoryPath, name, source.fingerprint)
    }
    return {
      ...source,
      revision: Number(classes?.revision ?? 0),
      classes: classes ? JSON.parse(String(classes.classes)) : [],
      boxes: reviewed ? JSON.parse(String(image.boxes)) : [],
      reviewed,
      sourceChanged: !!image && !reviewed,
    }
  }

  saveAnnotations(identity: ImageIdentity, source: ImageSource, input: unknown) {
    const parsed = annotationSave.safeParse(input)
    if (!parsed.success) throw new ProjectError(400, 'Check the annotation classes and box coordinates.')
    const { revision, fingerprint, classes, boxes, reviewed } = parsed.data
    const classIds = new Set(classes.map((entry) => entry.id))
    if (classIds.size !== classes.length || new Set(boxes.map((box) => box.id)).size !== boxes.length ||
      boxes.some((box) => !classIds.has(box.classId) || box.x + box.width > 1.000000001 || box.y + box.height > 1.000000001)) {
      throw new ProjectError(400, 'Each box must fit the image and refer to an existing class.')
    }
    const { projectId, directoryId, directoryPath, name } = identity
    return this.transaction(() => {
      const current = this.readAnnotations(identity, source)
      if (current.revision !== revision || source.fingerprint !== fingerprint) {
        throw new ProjectError(409, 'The annotations or source image changed. Reload the image before saving again.')
      }
      if (!reviewed && (current.reviewed || boxes.length)) {
        throw new ProjectError(400, 'Mark the image as reviewed when saving boxes.')
      }
      const removed = current.classes.filter((entry) => !classIds.has(entry.id))
      if (removed.length) {
        const referenced = this.db.prepare(`SELECT DISTINCT json_extract(box.value, '$.classId') AS id
          FROM image_annotations AS a, json_each(a.boxes) AS box
          WHERE a.project_id = ? AND NOT (a.directory_id = ? AND a.directory_path = ? AND a.name = ?)`)
          .all(projectId, directoryId, directoryPath, name)
        if (referenced.some(({ id }) => removed.some((entry) => entry.id === id))) {
          throw new ProjectError(409, 'A removed class is still used by boxes on another image. Reload the saved classes to keep it.')
        }
      }
      const next = revision + 1
      this.db.prepare(`INSERT INTO annotation_classes VALUES (?, ?, ?)
        ON CONFLICT(project_id) DO UPDATE SET revision = excluded.revision, classes = excluded.classes`)
        .run(projectId, next, JSON.stringify(classes))
      if (reviewed) this.db.prepare(`INSERT INTO image_annotations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, directory_id, directory_path, name) DO UPDATE SET
          fingerprint = excluded.fingerprint, width = excluded.width, height = excluded.height, boxes = excluded.boxes, source_revision = excluded.source_revision`)
        .run(projectId, directoryId, directoryPath, name, fingerprint, source.width, source.height, JSON.stringify(boxes), source.sourceRevision)
      return { revision: next }
    })
  }

  recipes(projectId: string): Recipe[] {
    return this.db.prepare(`SELECT id, name, recipes.revision, steps FROM recipes JOIN recipe_revisions AS r
      ON r.recipe_id = recipes.id AND r.revision = recipes.revision WHERE project_id = ? ORDER BY name_key`)
      .all(projectId)
      .map((row) => ({ id: String(row.id), name: String(row.name), revision: Number(row.revision), steps: JSON.parse(String(row.steps)) }))
  }

  // Every saved version of a recipe's steps, newest first.
  recipeRevisions(projectId: string, id: string): { revision: number; savedAt: string; steps: Recipe['steps'] }[] {
    this.recipe(projectId, id)
    return this.db.prepare('SELECT revision, saved_at, steps FROM recipe_revisions WHERE recipe_id = ? ORDER BY revision DESC').all(id)
      .map((row) => ({ revision: Number(row.revision), savedAt: String(row.saved_at), steps: JSON.parse(String(row.steps)) }))
  }

  private recipe(projectId: string, id: string): Recipe {
    const found = this.recipes(projectId).find((entry) => entry.id === id)
    if (!found) throw new ProjectError(404, 'This recipe no longer exists. Your steps are still here, so you can save them as a new recipe.')
    return found
  }

  private checkRecipeName(projectId: string, name: string, id = '') {
    const other = this.db.prepare('SELECT id FROM recipes WHERE project_id = ? AND name_key = ?').get(projectId, name.toLowerCase())
    if (other && other.id !== id) throw new ProjectError(409, 'A recipe with this name already exists in the project.')
  }

  private saveRevision(id: string, revision: number, steps: string) {
    this.db.prepare('INSERT INTO recipe_revisions (recipe_id, revision, steps, saved_at) VALUES (?, ?, ?, ?)')
      .run(id, revision, steps, new Date().toISOString())
  }

  createRecipe(projectId: string, input: unknown): Recipe {
    const fields = Object(input)
    const name = recipeName(fields.name)
    const steps = recipeSteps(fields.steps)
    return this.transaction(() => {
      if (!this.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new ProjectError(404, 'This project no longer exists.')
      this.checkRecipeName(projectId, name)
      const id = randomUUID()
      this.db.prepare('INSERT INTO recipes (id, project_id, name, name_key, revision) VALUES (?, ?, ?, ?, 1)').run(id, projectId, name, name.toLowerCase())
      this.saveRevision(id, 1, steps)
      return this.recipe(projectId, id)
    })
  }

  // Takes a new name, or new steps with the revision they were based on. Only steps make a new revision.
  updateRecipe(projectId: string, id: string, input: unknown): Recipe {
    const fields = Object(input)
    const name = fields.name === undefined ? undefined : recipeName(fields.name)
    const steps = fields.steps === undefined ? undefined : recipeSteps(fields.steps)
    return this.transaction(() => {
      const current = this.recipe(projectId, id)
      if (name !== undefined) {
        this.checkRecipeName(projectId, name, id)
        this.db.prepare('UPDATE recipes SET name = ?, name_key = ? WHERE id = ?').run(name, name.toLowerCase(), id)
      }
      if (steps !== undefined) {
        if (fields.revision !== current.revision) {
          throw new ProjectError(409, 'This recipe changed in another tab. Your steps are still here. Save them as a new recipe, or choose the recipe again to load its latest version.')
        }
        this.db.prepare('UPDATE recipes SET revision = ? WHERE id = ?').run(current.revision + 1, id)
        this.saveRevision(id, current.revision + 1, steps)
      }
      return this.recipe(projectId, id)
    })
  }

  removeRecipe(projectId: string, id: string) {
    const result = this.db.prepare('DELETE FROM recipes WHERE id = ? AND project_id = ?').run(id, projectId)
    if (result.changes === 0) throw new ProjectError(404, 'This recipe no longer exists.')
  }

  // Everything saved about a project, read in one moment. Images stay where they are.
  exportBundle(projectId: string): ProjectBundle {
    return this.transaction(() => {
      const row = this.db.prepare('SELECT record FROM projects WHERE id = ?').get(projectId)
      if (!row) throw new ProjectError(404, 'This project no longer exists.')
      const classes = this.db.prepare('SELECT revision, classes FROM annotation_classes WHERE project_id = ?').get(projectId)
      const known: { id: string; name: string; color: string }[] = classes ? JSON.parse(String(classes.classes)) : []
      const kept = new Set(known.map((entry) => entry.id))
      return {
        schemaVersion: BUNDLE_VERSION,
        exportedAt: new Date().toISOString(),
        project: JSON.parse(String(row.record)),
        classes: { revision: Number(classes?.revision ?? 0), classes: known },
        images: this.db.prepare(`SELECT directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision
          FROM image_annotations WHERE project_id = ? ORDER BY rowid`).all(projectId).map((image) => ({
          directoryId: String(image.directory_id), directoryPath: String(image.directory_path), name: String(image.name),
          fingerprint: String(image.fingerprint), width: Number(image.width), height: Number(image.height),
          sourceRevision: image.source_revision === null ? null : String(image.source_revision),
          // An image whose file changed can still name a class that was deleted since; import would refuse it.
          boxes: (JSON.parse(String(image.boxes)) as ProjectBundle['images'][number]['boxes']).filter((box) => kept.has(box.classId)),
        })),
        recipes: this.recipes(projectId).map(({ id, name, revision }) => ({
          id, name, revision, revisions: this.recipeRevisions(projectId, id).reverse(),
        })),
        graph: this.graph(projectId),
        runs: this.runs(projectId).map(({ createdAt, modelId, datasetName, epochs, imageSize, batch, seed }) =>
          ({ createdAt, modelId, datasetName, epochs, imageSize, batch, seed })),
        exports: this.exports(projectId).map(({ createdAt, name, path, seed, classes, counts }) => ({
          createdAt, name, path, seed, classes,
          images: Object.values(counts).reduce((total, split) => total + split.images, 0),
        })),
      }
    })
  }

  // Never records folder grants: every folder has to be confirmed in the picker on this computer.
  // Runs and exports are only counted, since their files are not in the bundle.
  importBundle(input: unknown, action: BundleAction): BundleImportReply {
    const bundle = readBundle(input)
    const project = validate(bundle.project)
    const preview = (): BundlePreview => {
      const conflicts: BundlePreview['conflicts'] = []
      if (this.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(project.id)) conflicts.push('id')
      if (this.db.prepare('SELECT 1 FROM projects WHERE name_key = ?').get(project.name.toLowerCase())) conflicts.push('name')
      return {
        name: project.name,
        conflicts,
        directories: project.directories.map((directory) => directory.path),
        classes: bundle.classes.classes.length,
        images: bundle.images.length,
        boxes: bundle.images.reduce((total, image) => total + image.boxes.length, 0),
        recipes: bundle.recipes.length,
        flows: bundle.graph.content?.flows.length ?? 0,
        runs: bundle.runs.length,
        exports: bundle.exports.length,
      }
    }
    if (action === 'preview') return { ...preview(), imported: null }
    return this.transaction(() => {
      const found = preview()
      if (action === 'import' && found.conflicts.length) return { ...found, imported: null }
      const copy = action === 'copy'
      const saved = this.write(copy ? { ...project, id: randomUUID(), name: this.freeName(project.name) } : project)
      if (bundle.classes.revision || bundle.classes.classes.length) {
        this.db.prepare('INSERT INTO annotation_classes (project_id, revision, classes) VALUES (?, ?, ?)')
          .run(saved.id, bundle.classes.revision, JSON.stringify(bundle.classes.classes))
      }
      const addImage = this.db.prepare(`INSERT INTO image_annotations
        (project_id, directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      for (const image of bundle.images) {
        addImage.run(saved.id, image.directoryId, image.directoryPath, image.name, image.fingerprint,
          image.width, image.height, JSON.stringify(image.boxes), image.sourceRevision)
      }
      for (const recipe of bundle.recipes) {
        // Recipe ids are unique across projects.
        const id = copy || this.db.prepare('SELECT 1 FROM recipes WHERE id = ?').get(recipe.id) ? randomUUID() : recipe.id
        this.db.prepare('INSERT INTO recipes (id, project_id, name, name_key, revision) VALUES (?, ?, ?, ?, ?)')
          .run(id, saved.id, recipe.name, recipe.name.toLowerCase(), recipe.revision)
        for (const entry of recipe.revisions) {
          this.db.prepare('INSERT INTO recipe_revisions (recipe_id, revision, steps, saved_at) VALUES (?, ?, ?, ?)')
            .run(id, entry.revision, JSON.stringify(entry.steps), entry.savedAt)
        }
      }
      if (bundle.graph.content) {
        this.db.prepare('INSERT INTO graphs (project_id, revision, content) VALUES (?, ?, ?)')
          .run(saved.id, bundle.graph.revision, JSON.stringify(bundle.graph.content))
      }
      return { ...found, imported: { id: saved.id, name: saved.name } }
    })
  }

  private freeName(name: string): string {
    const taken = this.db.prepare('SELECT 1 FROM projects WHERE name_key = ?')
    let candidate = name
    for (let n = 1; taken.get(candidate.toLowerCase()); n++) {
      const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`
      candidate = name.slice(0, 60 - suffix.length).trimEnd() + suffix
    }
    return candidate
  }

  // A complete copy of the database, taken while the app runs. `file` must be new or empty.
  backupTo(file: string) {
    this.db.prepare('VACUUM INTO ?').run(file)
  }

  importProjects(input: unknown) {
    if (!Array.isArray(input) || input.length > 500) throw new ProjectError(400, 'Invalid browser project list.')
    const records = input.map(validate)
    return this.transaction(() => {
      let imported = 0
      const skipped: string[] = []
      const samples = new Map(seedProjects.map((sample) => [sample.id, JSON.stringify(validate(sample))]))
      const lookup = this.db.prepare('SELECT id, record FROM projects WHERE id = ? OR name_key = ?')
      for (const project of records) {
        const conflicts = lookup.all(project.id, project.name.toLowerCase())
        const replaceSample = conflicts.length === 1 && conflicts[0].id === project.id &&
          conflicts[0].record === samples.get(project.id) && conflicts[0].record !== JSON.stringify(project)
        if (conflicts.length && !replaceSample) {
          skipped.push(project.name)
          continue
        }
        this.write(project)
        imported++
      }
      return { imported, skipped }
    })
  }
}

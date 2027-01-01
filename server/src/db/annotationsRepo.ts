import { annotationSave, type ImageAnnotations, type ImageIdentity, type ImageSource } from '@scope/shared/annotationSchema'
import { managedDirectoryId, managedDirectoryPath, parseManagedDatasetId } from '@scope/shared/managedDataSchema'
import { type DbContext, ProjectError } from './connection.ts'
import { listProjects } from './projectsRepo.ts'

// The folder's own reviews, plus detached ones: labels saved for a directory that is no longer
// assigned under that id and path. The listing matches those to files (see reconnect).
export function imageReviews(ctx: DbContext, identity: Omit<ImageIdentity, 'name'>) {
  const project = ctx.verifyImageDirectory(identity)
  const managed = parseManagedDatasetId(identity.directoryId) !== null
  return ctx.db.prepare(`SELECT rowid AS id, directory_id, directory_path, name, source_revision, boxes = '[]' AS empty
    FROM image_annotations WHERE project_id = ? ORDER BY rowid`)
    .all(identity.projectId)
    .map((row) => ({
      id: Number(row.id), name: String(row.name), revision: row.source_revision, empty: !!row.empty,
      own: row.directory_id === identity.directoryId && row.directory_path === identity.directoryPath,
      detached: !managed && !project.directories.some((d) => d.id === row.directory_id && d.path === row.directory_path),
    }))
    .filter((review) => review.own || review.detached)
    .map(({ own: _, ...review }) => review)
}

// The saved labels of some of a project's folders, read together so an export sees one moment.
// `source` is the folder's place in the list.
export function readDatasetAnnotations(ctx: DbContext, projectId: string, folders: Omit<ImageIdentity, 'name' | 'projectId'>[]) {
  return ctx.transaction(() => {
    const projects = folders.map((folder) => ctx.verifyImageDirectory({ projectId, ...folder }))
    const saved = ctx.db.prepare('SELECT revision, classes FROM annotation_classes WHERE project_id = ?').get(projectId)
    const rows = ctx.db.prepare(`SELECT name, fingerprint, source_revision, boxes FROM image_annotations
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

export function annotationClasses(ctx: DbContext, projectId: string): ImageAnnotations['classes'] {
  const saved = ctx.db.prepare('SELECT classes FROM annotation_classes WHERE project_id = ?').get(projectId)
  return saved ? (JSON.parse(String(saved.classes)) as ImageAnnotations['classes']) : []
}

export function classNames(ctx: DbContext, projectId: string): string[] {
  return annotationClasses(ctx, projectId).map((entry) => entry.name)
}

// Counts of the saved labels, for the dashboard.
export function labelCounts(ctx: DbContext, projectId: string) {
  // Only folders still assigned for reading and ready managed datasets: detached labels don't count twice.
  const read = ctx.db.prepare(`SELECT COUNT(*) AS total, COALESCE(SUM(boxes = '[]'), 0) AS empty,
    COALESCE(SUM(json_array_length(boxes)), 0) AS boxes FROM image_annotations
    WHERE project_id = ? AND directory_id = ? AND directory_path = ?`)
  const images = { total: 0, empty: 0, boxes: 0 }
  for (const directory of listProjects(ctx).find((project) => project.id === projectId)?.directories ?? []) {
    if (directory.access === 'write') continue
    const row = read.get(projectId, directory.id, directory.path)!
    images.total += Number(row.total)
    images.empty += Number(row.empty)
    images.boxes += Number(row.boxes)
  }
  for (const dataset of ctx.db.prepare("SELECT id FROM datasets WHERE project_id = ? AND status = 'ready'").all(projectId)) {
    const id = String(dataset.id)
    const row = read.get(projectId, managedDirectoryId(id), managedDirectoryPath(id))!
    images.total += Number(row.total)
    images.empty += Number(row.empty)
    images.boxes += Number(row.boxes)
  }
  return {
    classes: classNames(ctx, projectId).length,
    labeledImages: Number(images.total) - Number(images.empty),
    emptyImages: Number(images.empty),
    boxes: Number(images.boxes),
  }
}

// Moves labels to the file they belong to, after the listing recognized it under a new
// directory assignment, path or name. Labels already saved for the target are kept.
export function reconnectAnnotations(ctx: DbContext, identity: Omit<ImageIdentity, 'name'>, moved: [id: number, name: string][]) {
  if (!moved.length) return
  ctx.transaction(() => {
    ctx.verifyImageDirectory(identity)
    const move = ctx.db.prepare(`UPDATE OR IGNORE image_annotations SET directory_id = ?, directory_path = ?, name = ?
      WHERE rowid = ? AND project_id = ?`)
    for (const [id, name] of moved) move.run(identity.directoryId, identity.directoryPath, name, id, identity.projectId)
  })
}

// A folder copied or moved to another disk has new files, so the listing can't recognize them.
// Identical content does: an image without labels gets a copy of the detached ones.
function copyDetached(ctx: DbContext, identity: ImageIdentity, source: ImageSource) {
  if (parseManagedDatasetId(identity.directoryId) !== null) return
  const project = ctx.verifyImageDirectory(identity)
  const { projectId, directoryId, directoryPath, name } = identity
  const match = ctx.db.prepare(`SELECT rowid AS id, directory_id, directory_path FROM image_annotations
    WHERE project_id = ? AND fingerprint = ? ORDER BY name = ? DESC, rowid DESC`)
    .all(projectId, source.fingerprint, name)
    .find((row) => !project.directories.some((d) => d.id === row.directory_id && d.path === row.directory_path))
  if (!match) return
  ctx.db.prepare(`INSERT OR IGNORE INTO image_annotations
    (project_id, directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision)
    SELECT project_id, ?, ?, ?, fingerprint, width, height, boxes, ? FROM image_annotations WHERE rowid = ?`)
    .run(directoryId, directoryPath, name, source.sourceRevision, match.id)
}

function readAnnotations(ctx: DbContext, identity: ImageIdentity, source: ImageSource): ImageAnnotations {
  ctx.verifyImageDirectory(identity)
  const { projectId, directoryId, directoryPath, name } = identity
  const classes = ctx.db.prepare('SELECT revision, classes FROM annotation_classes WHERE project_id = ?').get(projectId)
  const image = ctx.db.prepare(`SELECT fingerprint, boxes, source_revision FROM image_annotations
    WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`).get(projectId, directoryId, directoryPath, name)
  const reviewed = image?.fingerprint === source.fingerprint
  if (reviewed && image.source_revision !== source.sourceRevision) {
    ctx.db.prepare(`UPDATE image_annotations SET source_revision = ?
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

export function getAnnotations(ctx: DbContext, identity: ImageIdentity, source: ImageSource): ImageAnnotations {
  copyDetached(ctx, identity, source)
  return readAnnotations(ctx, identity, source)
}

export function saveAnnotations(ctx: DbContext, identity: ImageIdentity, source: ImageSource, input: unknown): { revision: number } {
  const parsed = annotationSave.safeParse(input)
  if (!parsed.success) throw new ProjectError(400, 'Check the annotation classes and box coordinates.')
  const { revision, fingerprint, classes, boxes, reviewed } = parsed.data
  const classIds = new Set(classes.map((entry) => entry.id))
  if (classIds.size !== classes.length || new Set(boxes.map((box) => box.id)).size !== boxes.length ||
    boxes.some((box) => !classIds.has(box.classId) || box.x + box.width > 1.000000001 || box.y + box.height > 1.000000001)) {
    throw new ProjectError(400, 'Each box must fit the image and refer to an existing class.')
  }
  const { projectId, directoryId, directoryPath, name } = identity
  return ctx.transaction(() => {
    const current = readAnnotations(ctx, identity, source)
    if (current.revision !== revision || source.fingerprint !== fingerprint) {
      throw new ProjectError(409, 'The annotations or source image changed. Reload the image before saving again.')
    }
    if (!reviewed && boxes.length) {
      throw new ProjectError(400, 'Mark the image as reviewed when saving boxes.')
    }
    const removed = current.classes.filter((entry) => !classIds.has(entry.id))
    if (removed.length) {
      const referenced = ctx.db.prepare(`SELECT DISTINCT json_extract(box.value, '$.classId') AS id
        FROM image_annotations AS a, json_each(a.boxes) AS box
        WHERE a.project_id = ? AND NOT (a.directory_id = ? AND a.directory_path = ? AND a.name = ?)`)
        .all(projectId, directoryId, directoryPath, name)
      if (referenced.some(({ id }) => removed.some((entry) => entry.id === id))) {
        throw new ProjectError(409, 'A removed class is still used by boxes on another image. Reload the saved classes to keep it.')
      }
    }
    const next = revision + 1
    ctx.db.prepare(`INSERT INTO annotation_classes VALUES (?, ?, ?)
      ON CONFLICT(project_id) DO UPDATE SET revision = excluded.revision, classes = excluded.classes`)
      .run(projectId, next, JSON.stringify(classes))
    if (reviewed) {
      ctx.db.prepare(`INSERT INTO image_annotations VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(project_id, directory_id, directory_path, name) DO UPDATE SET
          fingerprint = excluded.fingerprint, width = excluded.width, height = excluded.height, boxes = excluded.boxes, source_revision = excluded.source_revision`)
        .run(projectId, directoryId, directoryPath, name, fingerprint, source.width, source.height, JSON.stringify(boxes), source.sourceRevision)
    } else if (current.reviewed) {
      ctx.db.prepare(`DELETE FROM image_annotations
        WHERE project_id = ? AND directory_id = ? AND directory_path = ? AND name = ?`)
        .run(projectId, directoryId, directoryPath, name)
    }
    return { revision: next }
  })
}

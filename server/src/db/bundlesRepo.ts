import { randomUUID } from 'node:crypto'
import {
  BUNDLE_VERSION, projectBundleSchema,
  type BundleAction, type BundleImportReply, type BundlePreview, type ProjectBundle,
} from '@scope/shared/projectBundleSchema'
import { type DbContext, ProjectError, validateProject } from './connection.ts'
import { listExports, listRuns } from './datasetsRepo.ts'
import { getGraph } from './projectsRepo.ts'
import { listRecipes, recipeRevisions } from './recipesRepo.ts'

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

function freeName(ctx: DbContext, name: string): string {
  const taken = ctx.db.prepare('SELECT 1 FROM projects WHERE name_key = ?')
  let candidate = name
  for (let n = 1; taken.get(candidate.toLowerCase()); n++) {
    const suffix = n === 1 ? ' (copy)' : ` (copy ${n})`
    candidate = name.slice(0, 60 - suffix.length).trimEnd() + suffix
  }
  return candidate
}

// Everything saved about a project, read in one moment. Images stay where they are.
export function exportBundle(ctx: DbContext, projectId: string): ProjectBundle {
  return ctx.transaction(() => {
    const row = ctx.db.prepare('SELECT record FROM projects WHERE id = ?').get(projectId)
    if (!row) throw new ProjectError(404, 'This project no longer exists.')
    const classes = ctx.db.prepare('SELECT revision, classes FROM annotation_classes WHERE project_id = ?').get(projectId)
    const known: { id: string; name: string; color: string }[] = classes ? JSON.parse(String(classes.classes)) : []
    const kept = new Set(known.map((entry) => entry.id))
    return {
      schemaVersion: BUNDLE_VERSION,
      exportedAt: new Date().toISOString(),
      project: JSON.parse(String(row.record)),
      classes: { revision: Number(classes?.revision ?? 0), classes: known },
      images: ctx.db.prepare(`SELECT directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision
        FROM image_annotations WHERE project_id = ? ORDER BY rowid`).all(projectId).map((image) => ({
        directoryId: String(image.directory_id), directoryPath: String(image.directory_path), name: String(image.name),
        fingerprint: String(image.fingerprint), width: Number(image.width), height: Number(image.height),
        sourceRevision: image.source_revision === null ? null : String(image.source_revision),
        // An image whose file changed can still name a class that was deleted since; import would refuse it.
        boxes: (JSON.parse(String(image.boxes)) as ProjectBundle['images'][number]['boxes']).filter((box) => kept.has(box.classId)),
      })),
      recipes: listRecipes(ctx, projectId).map(({ id, name, revision }) => ({
        id, name, revision, revisions: recipeRevisions(ctx, projectId, id).reverse(),
      })),
      graph: getGraph(ctx, projectId),
      runs: listRuns(ctx, projectId).map(({ createdAt, modelId, datasetName, epochs, imageSize, batch, seed }) =>
        ({ createdAt, modelId, datasetName, epochs, imageSize, batch, seed })),
      exports: listExports(ctx, projectId).map(({ createdAt, name, path, seed, classes, counts }) => ({
        createdAt, name, path, seed, classes,
        images: Object.values(counts).reduce((total, split) => total + split.images, 0),
      })),
    }
  })
}

// Never records folder grants: every folder has to be confirmed in the picker on this computer.
// Runs and exports are only counted, since their files are not in the bundle.
export function importBundle(ctx: DbContext, input: unknown, action: BundleAction): BundleImportReply {
  const bundle = readBundle(input)
  const project = validateProject(bundle.project)
  const preview = (): BundlePreview => {
    const conflicts: BundlePreview['conflicts'] = []
    if (ctx.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(project.id)) conflicts.push('id')
    if (ctx.db.prepare('SELECT 1 FROM projects WHERE name_key = ?').get(project.name.toLowerCase())) conflicts.push('name')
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
  return ctx.transaction(() => {
    const found = preview()
    if (action === 'import' && found.conflicts.length) return { ...found, imported: null }
    const copy = action === 'copy'
    const saved = ctx.writeProject(copy ? { ...project, id: randomUUID(), name: freeName(ctx, project.name) } : project)
    if (bundle.classes.revision || bundle.classes.classes.length) {
      ctx.db.prepare('INSERT INTO annotation_classes (project_id, revision, classes) VALUES (?, ?, ?)')
        .run(saved.id, bundle.classes.revision, JSON.stringify(bundle.classes.classes))
    }
    const addImage = ctx.db.prepare(`INSERT INTO image_annotations
      (project_id, directory_id, directory_path, name, fingerprint, width, height, boxes, source_revision)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    for (const image of bundle.images) {
      addImage.run(saved.id, image.directoryId, image.directoryPath, image.name, image.fingerprint,
        image.width, image.height, JSON.stringify(image.boxes), image.sourceRevision)
    }
    for (const recipe of bundle.recipes) {
      // Recipe ids are unique across projects.
      const id = copy || ctx.db.prepare('SELECT 1 FROM recipes WHERE id = ?').get(recipe.id) ? randomUUID() : recipe.id
      ctx.db.prepare('INSERT INTO recipes (id, project_id, name, name_key, revision) VALUES (?, ?, ?, ?, ?)')
        .run(id, saved.id, recipe.name, recipe.name.toLowerCase(), recipe.revision)
      for (const entry of recipe.revisions) {
        ctx.db.prepare('INSERT INTO recipe_revisions (recipe_id, revision, steps, saved_at) VALUES (?, ?, ?, ?)')
          .run(id, entry.revision, JSON.stringify(entry.steps), entry.savedAt)
      }
    }
    if (bundle.graph.content) {
      ctx.db.prepare('INSERT INTO graphs (project_id, revision, content) VALUES (?, ?, ?)')
        .run(saved.id, bundle.graph.revision, JSON.stringify(bundle.graph.content))
    }
    return { ...found, imported: { id: saved.id, name: saved.name } }
  })
}

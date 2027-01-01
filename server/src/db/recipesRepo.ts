import { randomUUID } from 'node:crypto'
import { parseSteps } from '@scope/shared/preprocessSteps'
import type { Recipe } from '@scope/shared/recipe'
import { type DbContext, ProjectError } from './connection.ts'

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

export function listRecipes(ctx: DbContext, projectId: string): Recipe[] {
  return ctx.db.prepare(`SELECT id, name, recipes.revision, steps FROM recipes JOIN recipe_revisions AS r
    ON r.recipe_id = recipes.id AND r.revision = recipes.revision WHERE project_id = ? ORDER BY name_key`)
    .all(projectId)
    .map((row) => ({ id: String(row.id), name: String(row.name), revision: Number(row.revision), steps: JSON.parse(String(row.steps)) }))
}

function requireRecipe(ctx: DbContext, projectId: string, id: string): Recipe {
  const found = listRecipes(ctx, projectId).find((entry) => entry.id === id)
  if (!found) throw new ProjectError(404, 'This recipe no longer exists. Your steps are still here, so you can save them as a new recipe.')
  return found
}

function checkRecipeName(ctx: DbContext, projectId: string, name: string, id = '') {
  const other = ctx.db.prepare('SELECT id FROM recipes WHERE project_id = ? AND name_key = ?').get(projectId, name.toLowerCase())
  if (other && other.id !== id) throw new ProjectError(409, 'A recipe with this name already exists in the project.')
}

function saveRevision(ctx: DbContext, id: string, revision: number, steps: string) {
  ctx.db.prepare('INSERT INTO recipe_revisions (recipe_id, revision, steps, saved_at) VALUES (?, ?, ?, ?)')
    .run(id, revision, steps, new Date().toISOString())
}

// Every saved version of a recipe's steps, newest first.
export function recipeRevisions(ctx: DbContext, projectId: string, id: string): { revision: number; savedAt: string; steps: Recipe['steps'] }[] {
  requireRecipe(ctx, projectId, id)
  return ctx.db.prepare('SELECT revision, saved_at, steps FROM recipe_revisions WHERE recipe_id = ? ORDER BY revision DESC').all(id)
    .map((row) => ({ revision: Number(row.revision), savedAt: String(row.saved_at), steps: JSON.parse(String(row.steps)) }))
}

export function createRecipe(ctx: DbContext, projectId: string, input: unknown): Recipe {
  const fields = Object(input)
  const name = recipeName(fields.name)
  const steps = recipeSteps(fields.steps)
  return ctx.transaction(() => {
    if (!ctx.db.prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)) throw new ProjectError(404, 'This project no longer exists.')
    checkRecipeName(ctx, projectId, name)
    const id = randomUUID()
    ctx.db.prepare('INSERT INTO recipes (id, project_id, name, name_key, revision) VALUES (?, ?, ?, ?, 1)').run(id, projectId, name, name.toLowerCase())
    saveRevision(ctx, id, 1, steps)
    return requireRecipe(ctx, projectId, id)
  })
}

// Takes a new name, or new steps with the revision they were based on. Only steps make a new revision.
export function updateRecipe(ctx: DbContext, projectId: string, id: string, input: unknown): Recipe {
  const fields = Object(input)
  const name = fields.name === undefined ? undefined : recipeName(fields.name)
  const steps = fields.steps === undefined ? undefined : recipeSteps(fields.steps)
  return ctx.transaction(() => {
    const current = requireRecipe(ctx, projectId, id)
    if (name !== undefined) {
      checkRecipeName(ctx, projectId, name, id)
      ctx.db.prepare('UPDATE recipes SET name = ?, name_key = ? WHERE id = ?').run(name, name.toLowerCase(), id)
    }
    if (steps !== undefined) {
      if (fields.revision !== current.revision) {
        throw new ProjectError(409, 'This recipe changed in another tab. Your steps are still here. Save them as a new recipe, or choose the recipe again to load its latest version.')
      }
      ctx.db.prepare('UPDATE recipes SET revision = ? WHERE id = ?').run(current.revision + 1, id)
      saveRevision(ctx, id, current.revision + 1, steps)
    }
    return requireRecipe(ctx, projectId, id)
  })
}

export function removeRecipe(ctx: DbContext, projectId: string, id: string) {
  const result = ctx.db.prepare('DELETE FROM recipes WHERE id = ? AND project_id = ?').run(id, projectId)
  if (result.changes === 0) throw new ProjectError(404, 'This recipe no longer exists.')
}

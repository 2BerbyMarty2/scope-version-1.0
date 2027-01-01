# Projects, Bundles, Recipes & Graph API

- **Route handler:** [`server/src/routes/projects.ts`](../../server/src/routes/projects.ts)
- **Repository:** [`server/src/ProjectRepository.ts`](../../server/src/ProjectRepository.ts) (facade over `server/src/db/{connection,migrations,projectsRepo,annotationsRepo,recipesRepo,datasetsRepo,bundlesRepo}.ts`)
- **Schemas:** [`projectSchema.ts`](../../shared/src/projectSchema.ts), [`projectBundleSchema.ts`](../../shared/src/projectBundleSchema.ts), [`recipe.ts`](../../shared/src/recipe.ts), [`graphSchema.ts`](../../shared/src/graphSchema.ts), [`datasetSchema.ts`](../../shared/src/datasetSchema.ts)
- **Availability:** Requires open workspace. Mutations require same-origin `Origin`.

---

## Projects CRUD

### `GET /api/projects`
Returns `200 Project[]` — all projects stored in SQLite.

### `POST /api/projects`
Creates a project.
- **Body (`ProjectInput`):**
  ```json
  {
    "name": "PCB Defect Detection",
    "description": "Optional description (max 2000 chars)",
    "purpose": "Optional purpose (max 300 chars)",
    "tags": ["inspection", "pcb"],
    "modelIds": ["yolo11n"],
    "directories": [
      { "id": "dir-1", "path": "/abs/path/to/images", "access": "read" }
    ],
    "defaultImageDirectoryId": "dir-1",
    "workflow": null,
    "outputDefaults": null
  }
  ```
- **Returns:** `201 Project`
- **Errors:** `400` validation failure; `409` duplicate project name (case-insensitive).

### `PATCH /api/projects/:id`
Updates a project's fields (same `ProjectInput` shape). Automatically clears `defaultImageDirectoryId` if that directory is removed or loses read access.
- **Returns:** `200 Project`
- **Errors:** `400`, `404`, `409` (duplicate name).

### `DELETE /api/projects/:id`
Deletes a project from SQLite, removes its managed files under `<workspace>/projects/:id`, and moves its training run folders to the OS Trash (exported datasets outside the workspace are untouched).
- **Returns:** `200 {}`
- **Errors:** `404` missing project; `409` if the project has an active training run, dataset import, or export job.

### `POST /api/projects/import`
Imports legacy projects migrated from browser `localStorage` (`scope-projects`).
- **Body:** `Project[]`
- **Returns:** `200 { imported: number, skipped: string[] }`

---

## Metadata Project Bundles (`.scope-project.json`)

Lightweight JSON export/import containing project metadata, classes, annotations, recipe revisions, graph, and summaries of past runs/exports (never image bytes or model weights; max **50 MB**). For full self-contained archives including managed image files, see [Portable Archives](workspace-and-system.md#storage-management--portable-archives).

### `GET /api/projects/:id/bundle`
- **Returns:** `200 ProjectBundle` (`schemaVersion: 1`, `exportedAt`, `project`, `classes`, `images`, `recipes`, `graph`, `runs`, `exports`).
- **Errors:** `404` missing project; `413` bundle exceeds 50 MB.

### `POST /api/projects/import-bundle`
- **Body:**
  ```json
  {
    "action": "preview",
    "bundle": { "schemaVersion": 1, "...": "..." }
  }
  ```
  - `preview`: validates and returns counts + ID/name conflicts without modifying SQLite.
  - `import`: imports keeping original IDs (skips if project ID already exists).
  - `copy`: imports alongside existing projects using newly generated IDs.
- **Returns:** `200 BundleImportReply` (`{ name, conflicts, directories, classes, images, boxes, recipes, flows, runs, exports, imported: { id, name } | null }`).
- **Errors:** `400` invalid bundle or action; `413` exceeds 50 MB.

---

## Preprocessing Recipes

Each recipe stores a full version history in `recipe_revisions` so exports and derived datasets can record the exact revision used.

### `GET /api/projects/:id/recipes`
Returns `200 Recipe[]` (`{ id, name, revision, steps }`), sorted alphabetically by name.

### `POST /api/projects/:id/recipes`
Creates a recipe at `revision: 1`.
- **Body:** `{ "name": "Resize 640", "steps": [ ... ] }`
- **Returns:** `201 Recipe`
- **Errors:** `400` invalid name or steps; `404` missing project; `409` duplicate recipe name in project.

### `PATCH /api/projects/:id/recipes/:recipeId`
Renames a recipe and/or saves a new steps revision.
- **Body:** `{ "name"?: string, "steps"?: RecipeStep[], "revision"?: number }`
- Only sending `steps` increments `revision` and appends a row to `recipe_revisions`; `revision` must match the current DB revision.
- **Returns:** `200 Recipe`
- **Errors:** `404` missing recipe; `409` duplicate name or stale `revision`.

### `DELETE /api/projects/:id/recipes/:recipeId`
Deletes a recipe and all of its revisions. Returns `200 {}`.

### `GET /api/projects/:id/recipes/:recipeId/revisions`
Returns `200 RecipeRevision[]` (`{ revision, savedAt, steps }`), newest revision first.

---

## Recorded Dataset Exports

### `GET /api/projects/:id/exports`
Returns `200 SavedExport[]`, newest first. Checks disk for `manifest.json` on each record to populate `present: boolean`.

### `DELETE /api/projects/:id/exports/:exportId`
Removes the export record from SQLite without touching files on disk. Returns `200 {}` (`404` if not found).

---

## Project Graph

### `GET /api/projects/:id/graph`
Returns `200 SavedGraph` (`{ revision: number, content: GraphContent | null }`). `revision` is `0` and `content` is `null` until the first save.

### `PUT /api/projects/:id/graph`
Saves the project's graph flows with optimistic concurrency.
- **Body:** `{ "revision": 0, "content": { "flows": [...], "activeFlowId": "..." } }`
- **Returns:** `200 { "revision": 1 }`
- **Errors:** `400` invalid flow names/structure; `404` missing project; `409` stale `revision`.

# 11 · Directory workflows, project backups and preview polish

Drafted 2026-12-28. Closes the remaining usability gaps in [01 · Project images](01-project-images.md), [03 · Preprocessing](03-preprocessing.md) and project management: picking folders natively when assigning them, reusing assigned writable directories in output flows, exporting/backing up projects in the UI, browsing earlier recipe versions, and fixing 16-bit preview rendering.

## Goal

- Assign a project directory by choosing it in the native folder picker instead of typing paths by hand.
- Pre-target assigned writable directories when exporting datasets or preprocessing folders (still confirming writes through the picker).
- Export and restore a project's metadata, annotations, recipes and graphs from the UI, and create a SQLite backup from Settings.
- Open earlier versions of a saved preprocessing recipe and render 16-bit grayscale previews legibly.

## 11.1 · Native folder picker for directory assignment

- [x] Add `POST /api/project-images/pick-directory` in [project-images.ts](../../server/src/routes/project-images.ts) that invokes `file_manager` (`pick_folder`) with an optional starting path and returns `{ path }` (or `{ cancelled: true }`), using the existing own-page + `Origin` checks.
- [x] Add a "Browse…" button beside the path input in [DirectoryEditor.tsx](../../client/src/components/projects/DirectoryEditor.tsx) (used by both [ProjectFormDialog.tsx](../../client/src/components/projects/ProjectFormDialog.tsx) and [AssignDirectoriesDialog.tsx](../../client/src/components/projects/AssignDirectoriesDialog.tsx)). Keep manual typing available for paths on unmounted drives or remote machines.
- [x] When a folder is picked for `read` or `both` access and saved on the project, optionally record its read grant in `folder_grants` right away so opening Annotation needs no second picker prompt.
- [x] Test: picked path populates the editor and passes normalization/duplicate checks in [directories.ts](../../shared/src/directories.ts); cancelling the picker leaves the form unchanged.

## 11.2 · Output shortcuts for assigned writable directories

- [x] In [DatasetExport.tsx](../../client/src/components/export/DatasetExport.tsx) and [FolderRun.tsx](../../client/src/components/preprocess/FolderRun.tsx), list the project's assigned `write` and `both` directories as quick-select options that pass that path as the starting folder to the native write picker (preserving the rule in [DECISIONS.md](../DECISIONS.md) that every write destination is confirmed in the native picker).
- [x] Show a clear empty hint linking to "Assign directories" when no writable directory is assigned yet, while still allowing the user to pick any destination folder.

## 11.3 · Project export, import and database backup

- [x] Define a versioned `projectBundleSchema` in `shared/src/projectBundleSchema.ts` containing: schema version, exported timestamp, project record, classes, image annotations (directory path, filename, fingerprint, boxes/shapes, review state), recipes + revisions, graph flows, and export/run metadata summaries. Never include raw image bytes or model weights.
- [x] Add `GET /api/projects/:id/bundle` and `POST /api/projects/import-bundle` in [projects.ts](../../server/src/routes/projects.ts) and [ProjectRepository.ts](../../server/src/ProjectRepository.ts):
  - Import previews conflicts (same ID or name), lets the user import as a new copy with fresh IDs or skip duplicates, and runs inside one SQLite transaction.
  - Reuses the existing detached-label reconnection logic when the user assigns image folders on the new machine.
- [x] Add `POST /api/system/backup-db` (confirmed via native folder picker) that runs SQLite `VACUUM INTO` into a timestamped `scope-backup-YYYYMMDD-HHMMSS.sqlite` file without stopping the app.
- [x] Add "Export project" to [SettingsTab.tsx](../../client/src/pages/project/SettingsTab.tsx), "Import project file" alongside browser import on [ProjectsPage.tsx](../../client/src/pages/ProjectsPage.tsx), and "Back up database" in [SettingsPage.tsx](../../client/src/pages/SettingsPage.tsx).
- [x] Test: export a project with classes, boxes, recipes and a graph; import into a fresh database; verify all records round-trip and re-attaching the image folder reconnects labels; test malformed JSON rejection.

## 11.4 · Recipe revision history and preview polish

- [x] Extend `GET /api/projects/:id/recipes` (or add `GET /api/projects/:id/recipes/:recipeId/revisions`) to return earlier rows from `recipe_revisions`.
- [x] Add a version selector in [RecipeBar.tsx](../../client/src/components/preprocess/RecipeBar.tsx) to inspect an earlier revision in the preview and optionally "Save as latest version" (creating a new revision rather than rewriting history).
- [x] Fix 16-bit grayscale display scaling in [project_preview.py](../../vision/project_preview.py) (normalize `uint16` to `uint8` using min/max or 1–99% display stretch at the display boundary only, without altering the underlying pipeline steps or exported pixel values) and add a unit test with a synthetic 16-bit image.
- [x] Decide whether to keep the practice sample on CSS or run a small bundled sample PNG through `/api/project-images/preview`; if kept on CSS, mark it clearly in the preview header.

## Acceptance

1. Assign a folder using Browse… in New Project, open Annotation, and verify images load without a second picker prompt.
2. Export a project to a JSON bundle, import it into a separate temporary database, assign the same image folder, and verify classes, boxes, recipes and graphs return intact.
3. Run "Back up database" from Settings and open the resulting `.sqlite` file to confirm `PRAGMA integrity_check` returns `ok`.
4. Save three revisions of a preprocessing recipe, switch back to revision 1 in `RecipeBar`, and verify the preview updates and can be saved as revision 4.
5. Preview a synthetic 16-bit grayscale image with values in `[0, 4095]` and confirm the rendered PNG shows contrast rather than near-white.

## Risks and decisions

- **Bundle size:** Large projects with thousands of labeled images can produce multi-megabyte JSON bundles; stream or cap upload size sensibly (e.g. 50 MB) and validate with Zod before opening a write transaction.
- **Cross-machine paths:** Exported directory paths may use a different OS separator or mount point. Import must preserve paths as metadata and let the user assign the local folder so content-fingerprint reconnection recovers labels.

## Built (2026-12-28)

- A folder picked with Browse… gets its read grant when the project first opens it, not on save.
- Any picked folder can be saved to, including one assigned as "Read from". Exports only add a new numbered subfolder.
- Training runs and exports are summarized in a project file, not restored.
- The practice sample stays on CSS and says so.

Checked: all test suites, and in headless Chrome with a stand-in folder dialog: Browse, image loading without a second prompt, backup, import as a copy, save shortcuts and recipe versions. The backup file passes `PRAGMA integrity_check`. Not checked: the real native dialog, a 16-bit image in the browser, a bundle near 50 MB, phone width, Windows and Linux.

Left: 16-bit images are still clipped by folder runs, exports and thumbnails; imported labels are only reconnected when an image is opened.

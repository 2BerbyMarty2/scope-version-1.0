# 19 · Data safety, full portability and UI polish

Proposed 2026-12-29. Closes the remaining safety, portability and usability gaps across [Plan 17](17-managed-project-data.md) (17.3 and 17.5) and [Plan 18](18-project-workflows.md) (derived sets, inline renaming and in-project outputs), while tightening bundle performance and visual quality ahead of [Plans 13–15](README.md).

## 19.1 · Safety & UI polish (quick wins)

- [ ] **Move removed datasets to recoverable Trash.** Replace `rmSync` in [DatasetImports.ts](../../server/src/DatasetImports.ts) with a `file_manager` Trash helper (following [run_files.py](../../file_manager/run_files.py) and [model_files.py](../../file_manager/model_files.py)) so deleting an imported dataset or project never permanently destroys owned photos without Trash recovery. Show the storage size and label count affected in the confirmation dialog, and keep removal blocked while any import, export or training job is active.
- [ ] **Route-level code splitting.** Lazy-load heavy routes (`GraphTab`, `DataTab` / `KaggleBrowser`, `OutputTab`, `DevicePage`) in [App.tsx](../../client/src/App.tsx) with `React.lazy` and a compact dark-mode `Suspense` fallback to bring the initial client bundle well under Vite’s 500 kB warning threshold.
- [ ] **Kaggle connection test & opt-in live smoke test.** Add a **Test connection** action in [KaggleBrowser.tsx](../../client/src/components/data/KaggleBrowser.tsx) (`GET /api/kaggle/status?verify=1`) that validates credentials and network reachability without exposing secrets, plus an opt-in live network test (`SCOPE_LIVE_KAGGLE=1`) verifying search pagination, file listing and a tiny public versioned download.
- [ ] **Visual & keyboard UI audit.** Run the [ui-audit](../../.agents/skills/ui-audit/SKILL.md) pass on demo data at desktop and narrow mobile widths across [DataTab.tsx](../../client/src/pages/project/DataTab.tsx), [OutputTab.tsx](../../client/src/pages/project/OutputTab.tsx), [WorkflowEditor.tsx](../../client/src/components/projects/WorkflowEditor.tsx), [OverviewTab.tsx](../../client/src/pages/project/OverviewTab.tsx) and [ProjectHeader.tsx](../../client/src/components/projects/ProjectHeader.tsx). Fix any keyboard focus, truncation, overflow or contrast issues.

## 19.2 · In-project outputs, linked migration & derived sets (17.3 + 18.3)

- [ ] **Save outputs inside the project by default.** Add **Save in project** alongside **Save folder elsewhere** and **Download ZIP** in [DeliveryExport.tsx](../../client/src/components/export/DeliveryExport.tsx) and [DatasetExport.tsx](../../client/src/components/export/DatasetExport.tsx), writing under `<workspace>/projects/<project-id>/exports/` and `<workspace>/projects/<project-id>/processed/`. Keep **Save a copy elsewhere** through the native destination picker.
- [ ] **Migrate existing linked folders into project storage.** Add **Copy into project** per linked external directory in [DataTab.tsx](../../client/src/pages/project/DataTab.tsx) with a disk estimate and fresh read confirmation when needed. Verify every copied file, then remap existing `image_annotations`, default image selection and graph references from the linked directory ID to the new managed dataset ID inside one SQLite transaction. Retain external originals untouched and never auto-migrate folders.
- [ ] **Derived processed datasets (Process → Label).** In a **Process → Label** workflow, let users materialize a derived managed dataset from a source managed dataset and a pinned recipe revision. Record `parent_dataset_id`, `recipe_id` and `recipe_revision` in SQLite (following [db-migration](../../.agents/skills/db-migration/SKILL.md)) so Output detects the derived provenance and never applies that recipe twice. Keep the source dataset and its original pixels intact.
- [ ] **Rename managed datasets and images in Data.** Allow renaming a managed dataset (display name) and individual managed files in [DataTab.tsx](../../client/src/pages/project/DataTab.tsx) while preserving stable file IDs, SHA-256 fingerprints and annotation history. Linked external folders remain read-only for renaming (rename output copies only).

## 19.3 · Storage management & portable workspace backup/restore (17.5)

- [ ] **Settings → Storage.** Add a Storage section in [SettingsPage.tsx](../../client/src/pages/SettingsPage.tsx) showing the active workspace path, disk usage broken down by project (datasets, exports, runs) and available free space, with **Move workspace**, **Locate workspace**, **Back up workspace** and **Restore**.
- [ ] **Safe workspace relocation.** Block workspace moves while any import, export, delivery or training job (including detached workers) is running. Close SQLite handles, snapshot via `VACUUM INTO`, copy managed project folders and runs, verify checksums and switch `.scope-workspace.json` only after full verification. Keep the original folder until the user confirms cleanup. Resolve run, dataset and export references relative to the workspace root so resumed runs and History keep working after relocation.
- [ ] **Portable project archive.** Keep the existing lightweight JSON project file ([projectBundleSchema.ts](../../shared/src/projectBundleSchema.ts)) clearly labeled as metadata-only. Add a versioned portable archive (`.scope-project.zip`) bundling metadata, managed dataset files, labels, recipes, graph and a SHA-256 manifest, with opt-in checkboxes and size estimates for exports, run history and permitted weights. Disclose any uncopied linked folders before export; exclude credentials, folder grants and staging files.
- [ ] **Verified archive restore.** Restore portable archives into `<workspace>/staging/`, validate every path and checksum, remap conflicting project/dataset/recipe IDs and commit atomically. A failed restore must leave the active workspace untouched.

## 19.4 · Next ML milestones (sequence after 19.1–19.3)

Once project storage and workflows are self-contained and portable, proceed through the remaining ML plans in order:

1. **Warm inference & trained-model evaluation ([Plan 14](14-batch-inference-video-and-models.md)):** Keep a warm Python inference worker between images for instant **Try a model** suggestions, add whole-folder review queues, and run held-out evaluation so trained models report real mAP on their model pages instead of *"Not measured yet"*.
2. **Polygons & segmentation ([Plan 13](13-polygons-and-segmentation.md)):** Unlock the disabled **Polygon** tool in [AnnotationTab.tsx](../../client/src/pages/project/AnnotationTab.tsx), track polygons in [labels.py](../../vision/labels.py), and support YOLO11-seg export and training.
3. **Executable Graph flows ([Plan 15](15-graph-execution.md)):** Validate, preview and execute multi-stage pipelines built on the Graph tab against managed datasets, recipes and models.

## Implementation order

1. **19.1** first — low-risk safety and UX wins (Trash helper, code splitting, Kaggle connection check, UI audit) with no DB schema change.
2. **19.2** next — one clean SQLite migration (bump `SCHEMA_VERSION` 10 → 11 for derived-dataset provenance and in-project export metadata), then in-project outputs, linked-folder migration and managed renaming.
3. **19.3** after — **Settings → Storage**, workspace move, and portable project archives with full relocation/restore tests.
4. **19.4** afterwards — Plans 14, 13 and 15 on top of stable managed project storage.

## Acceptance checks

- [ ] Delete an imported dataset and confirm its folder lands in the OS Trash (not permanently deleted), while deletion is blocked during an active import, export or training run.
- [ ] Run `corepack pnpm build` and verify the main client entry chunk is under 500 kB after route-level code splitting.
- [ ] Migrate a linked folder with saved boxes, empty reviews and a graph node via **Copy into project**, remove the external folder, restart offline, and verify all annotations, dashboard counts and graph links survive intact.
- [ ] Materialize a derived processed dataset from a crop recipe, label it, export via Output, and verify the crop is applied exactly once and boxes align.
- [ ] Export a portable project archive, restore it into a disposable workspace at a different absolute path with the original workspace unavailable, and verify thumbnails, labels, recipes, graph, exports and History all work.
- [ ] Run [verify](../../.agents/skills/verify/SKILL.md) (typecheck, lint, server, client and Python tests) and [ui-audit](../../.agents/skills/ui-audit/SKILL.md) on demo data at desktop and mobile widths.

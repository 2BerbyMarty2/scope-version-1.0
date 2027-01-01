# 20 · Codebase structure & unified API layer

Proposed 2026-12-29. Refactors the S.C.O.P.E. codebase incrementally to break up oversized modules, unify client API fetching, reduce duplicated server HTTP/origin boilerplate, and tidy the repository root — **without changing any HTTP endpoints, SQLite schema (`SCHEMA_VERSION` stays 11), or user-facing behavior**.

## Goals & Guardrails

- **Behavior-preserving:** Every endpoint documented in [docs/api/](../api/README.md) keeps its exact path, status codes, headers, and payload shapes.
- **Zero database migration:** SQLite tables and `PRAGMA user_version` do not change.
- **Incremental & releasable:** Each phase (20.1–20.4) lands independently with `corepack pnpm typecheck`, `corepack pnpm lint`, `corepack pnpm test`, `corepack pnpm build`, and Python `unittest` suites green before moving to the next.
- **Keep docs synchronized:** Update [docs/api/client-data-fetching.md](../api/client-data-fetching.md), [docs/ARCHITECTURE.md](../ARCHITECTURE.md), and [server/README.md](../../server/README.md) as modules move.

---

## 20.1 · Unified client API layer (`client/src/api/`) *(Lowest risk, immediate win)*

Currently `fetch('/api/...')` calls are scattered across 15+ files and only [projects.ts](../../client/src/store/projects.ts) handles `503 { code: 'workspace' }` to trigger workspace recovery.

- [x] **Create `client/src/api/client.ts`:** One shared `apiFetch<T>()` helper handling:
  - `Content-Type: application/json` validation and `{ error }` extraction (typed `ApiError` carrying HTTP `status` and optional `code`).
  - Automatic `useWorkspaceStore.getState().check()` whenever *any* endpoint returns `503` with `code === 'workspace'`.
  - Clean `AbortSignal` passthrough and optional binary/stream helpers (for image URLs and portable archive uploads).
- [x] **Create typed domain modules under `client/src/api/`:**
  - `projects.ts` (projects CRUD, bundles, recipes, revisions, exports list, graph)
  - `datasets.ts` (managed datasets, files, local/Kaggle/migration/derive jobs, YOLO labels, Kaggle search/inspect)
  - `images.ts` (`imageUrl`, folder grants/pickers, summary, list, annotations, preview, predict, `releaseGrant` with `keepalive`)
  - `exports.ts` (export jobs, deliveries, folder runs, proposals)
  - `models.ts` (model folders, downloads, import, rename, usage, remove)
  - `training.ts` (training runs CRUD, resume, cancel, publish)
  - `storage.ts` (storage summary, move workspace, portable archives, DB backup, agent access)
- [x] **Migrate stores, hooks and components** (`useProjectsStore`, `useDownloadsStore`, `useExportJob`, `useManagedDatasets`, `useTrainingRuns`, `ProjectImageList`, `KaggleBrowser`, `StoragePanel`, `ActiveJobsCard`, `AgentAccess`, `DatabaseBackup`) to import from `client/src/api/*` instead of calling raw `fetch('/api/...')`.
- [ ] **Optional follow-up (evaluate after migration):** Install **TanStack Query** (already chosen in [AGENTS.md](../../AGENTS.md)) to replace manual `useEffect` + `setTimeout` polling loops in `useExportJob`, `useTrainingRuns`, `DataTab`, and `ActiveJobsCard` with declarative `useQuery` + `refetchInterval`.
- [x] **Add unit tests** in `client/test/api-client.test.ts` verifying `503 { code: 'workspace' }` dispatch, error normalization, non-JSON error handling, and `AbortSignal` propagation.

---

## 20.2 · Server DB split, shared HTTP helpers & route cleanup *(Biggest maintainability win)*

Currently [ProjectRepository.ts](../../server/src/ProjectRepository.ts) is 1,179 lines, [routes/project-images.ts](../../server/src/routes/project-images.ts) is 516 lines combining image reads and `/api/exports/*`, and `server/src/` has ~25 flat files with repeated same-origin/error handling across every route file.

- [x] **Centralize HTTP guards & error handling in `server/src/http/`:**
  - Move `http.ts` and `folderGrants.ts` into `server/src/http/` (`guards.ts` and `grantStore.ts`, keeping compatibility re-exports).
  - Add `assertSameOrigin(req, message?)`, `hasSameOrigin(req)` and shared helpers so individual route files stop repeating origin checks.
  - Extract an in-memory `FolderGrantStore` (read grants + destination grants + picked paths) shared cleanly by image and export routes.
- [x] **Split `routes/exports.ts` out of `routes/project-images.ts`:**
  - `routes/project-images.ts` owns only `/api/project-images/*` (pickers, grants, browsing, annotations, preview, predict, dataset-check, delivery-preview, find/reveal exports).
  - `routes/exports.ts` owns `/api/exports/*` (dataset jobs, folder runs, deliveries, ZIP streaming, job polling/cancel, agent export proposals).
- [x] **Decompose `ProjectRepository.ts` into `server/src/db/`:**
  - `db/connection.ts` — SQLite open/close (`create: false` guard), `transaction()`, `backupTo()`, `ProjectError`.
  - `db/migrations.ts` — Schema versions `1..11` and pre-migration backup logic.
  - `db/projectsRepo.ts` — Projects CRUD, legacy import, graphs, folder grants.
  - `db/annotationsRepo.ts` — Annotation classes, image annotations, detach/reconnect, label counts.
  - `db/recipesRepo.ts` — Recipes and `recipe_revisions`.
  - `db/datasetsRepo.ts` — Managed datasets, dataset files, import jobs, YOLO label apply, recorded exports, training run records.
  - `db/bundlesRepo.ts` — Metadata `.scope-project.json` export/import.
  - Keep `ProjectRepository` as a thin facade re-exporting/composing those modules first so existing callers and all 236 server tests require minimal churn, then narrow callers over time.
- [ ] **Optional follow-up:** Group remaining flat service files into `server/src/services/` if desired.

---

## 20.3 · Thin out oversized React feature panels *(Medium payoff)*

Three UI modules currently sit around 650–700 lines, mixing polling/network orchestration with large form layouts:

- [x] **`DeliveryExport.tsx` (704 lines → hook + sections):**
  - Extract `useDeliverySession.ts` (source grants, debounced `delivery-preview`, confirmation flags, job submission).
  - Extract `DeliveryPreviewPanel.tsx` for preview summary, collisions, affected images, problems and preview table.
- [x] **`AnnotationTab.tsx` (694 lines → hook + shell):**
  - Extract `useAnnotationDocument.ts` (loading/saving annotations, revision conflict handling, undo/redo history, dirty state, keyboard shortcuts).
  - Keep `AnnotationTab.tsx` focused on layout composition and panel visibility from `project.workflow`.
- [x] **`DataTab.tsx` (654 lines → hook + cards):**
  - Extract `useProjectDataTab.ts` (datasets + jobs + recipes loading, 750 ms active-job polling, cancel/retry/rename/delete/migrate/derive actions).
  - Split JSX into `ManagedDatasetCard.tsx`, `LinkedDirectoriesSection.tsx`, and `ImportJobsBanner.tsx`.

---

## 20.4 · Repository root & Python runner polish *(Optional / low priority)*

- [x] **Unified Python test command:** Add a root script (`"test:py"`) in [package.json](../../package.json) that runs `unittest discover` across `vision`, `file_manager`, `dataset_export`, and `computer_diagnostics` in one command.
- [ ] **Optional Python folder grouping (`python/`):** Only if root clutter is bothersome, move the 4 Python packages under `python/` with a shared `pyproject.toml` and update `PYTHONPATH` in [server/src/process.ts](../../server/src/process.ts). *(Skip if it adds friction to existing Python tooling/scripts.)*
- [ ] **Clean up legacy root docs:** Archive or consolidate root `PLAN.md` and `HANDOFF.md` into `docs/` (keeping `README.md`, `AGENTS.md`, `CLAUDE.md`, `CHANGELOG.md` at the root) and verify no links break.

---

## Implementation order

1. **20.1 (`client/src/api/`)** first — self-contained client change that fixes inconsistent `503` workspace handling and shrinks component fetch code right away.
2. **20.2 (`server/src/db/`, `http/`, `routes/exports.ts`, `services/`)** next — eliminates the 1,179-line repository bottleneck and repeated route guards before Plans 14 / 13 / 15 add more endpoints and tables.
3. **20.3 (large React panels)** next — keeps Annotation, Data, and Output maintainable before adding Polygon tools (Plan 13) and Warm Inference / Review Queue (Plan 14).
4. **20.4 (root & Python script polish)** last, keeping the `python/` move optional.

## Acceptance checks

- [ ] `grep -rn "fetch(" client/src/` returns hits only in `client/src/api/` (and `DeviceInspector.ts` test-injectable default if kept).
- [ ] Every server route file uses shared same-origin and error middleware; no `server/src/` source file exceeds ~450 lines (excluding tests).
- [ ] All existing tests pass unchanged (or with updated import paths only):
  - `corepack pnpm typecheck`
  - `corepack pnpm lint`
  - `corepack pnpm test` (236+ server tests, 39+ client tests)
  - `corepack pnpm build` (main client chunk stays well under 500 kB)
  - Python `unittest` suites (`vision`, `file_manager`, `dataset_export`, `computer_diagnostics`)
- [ ] [docs/api/](../api/README.md), [docs/ARCHITECTURE.md](../ARCHITECTURE.md), and [server/README.md](../../server/README.md) links all resolve with 0 broken links.

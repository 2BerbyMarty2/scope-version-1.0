# 08 · Project restructure and architecture

**Draft.** Reorganize the repository into a pnpm monorepo with a standalone Fastify backend, a shared schema package, a feature-sliced React frontend, and a unified Python workspace. Preserve all existing behavior, localhost security checks, SQLite storage, and tests at every phase.

## Why restructure

1. **Vite currently hosts backend logic.** [client/vite/projects.ts](../../client/vite/projects.ts), [project-images.ts](../../client/vite/project-images.ts), [system-info.ts](../../client/vite/system-info.ts), and [model-folders.ts](../../client/vite/model-folders.ts) handle HTTP routing, JSON parsing, localhost origin checks, in-memory folder grants, and SQLite access inside Vite middleware. `ProjectRepository` is instantiated separately in multiple plugins, `dist/` cannot run standalone without `vite preview`, and long-running jobs (downloads, dataset export, YOLO training) do not belong in Vite dev middleware.
2. **Shared contracts are scattered.** There is no root workspace or shared package. [client/tsconfig.node.json](../../client/tsconfig.node.json) reaches into `../server/src`, while [ProjectRepository](../../server/src/ProjectRepository.ts), a Vite plugin and server tests reach back into `client/src/` for schemas, types and the sample projects.
3. **Frontend components are unevenly organized.** `client/src/components/` has 31 loose top-level files mixing generic UI primitives with domain components, alongside newer feature folders (`annotate/`, `preprocess/`, `graph/`, `diagnostics/`, `os/`, `model-page/`). `client/src/data/` mixes Zod schemas, business logic, static profiles, and seed fixtures.
4. **Root directory mixes source, catalog, assets, and runtime data.** Three Python packages (`vision/`, `computer_diagnostics/`, `file_manager/`) sit directly at the repo root with near-duplicate `commands.py` runners, separate `status.py` result helpers and separate `requirements.txt` files.

## Target layout

```text
scope/
├── package.json                 # Root scripts: dev, build, test, typecheck
├── pnpm-workspace.yaml          # workspaces: ["apps/*", "packages/*"]
├── tsconfig.base.json           # Shared TS compiler options
│
├── apps/
│   ├── web/                     # (was client/) Pure React + Vite SPA
│   │   ├── package.json
│   │   ├── vite.config.ts       # React + Tailwind + `/api` proxy to server
│   │   └── src/
│   │       ├── app/             # App.tsx, Layout, router (lazy-loaded routes), providers
│   │       ├── shared/          # Domain-agnostic UI & utilities
│   │       │   ├── api/         # Typed fetch client + error handling
│   │       │   ├── components/  # Dialog, IconButton, ChipFilter, ExternalLink, icons
│   │       │   ├── hooks/       # useMediaQuery, useFocusHeading, usePageTitle
│   │       │   └── styles/      # index.css, styles.ts
│   │       └── features/        # Vertical slices (components, hooks, store, lib, pages)
│   │           ├── projects/    # ProjectsPage, ProjectPage shell, OverviewTab, DirectoryEditor, AccessMenu
│   │           ├── models/      # ModelsPage, ModelPage, ModelsList, ModelPicker, badges, filters
│   │           ├── annotation/  # AnnotationTab, canvas, classes, image list, draft logic
│   │           ├── preprocess/  # PreprocessPanel, StepRow, ParamControl
│   │           ├── graph/       # GraphTab, React Flow canvas, nodes, edges
│   │           ├── training/    # TrainingTab, HistoryTab
│   │           ├── device/      # DevicePage, DeviceInspector, merge, compat, benchmark/, os/, diagnostics/
│   │           ├── settings/    # SettingsPage, settings store
│   │           └── guide/       # GuidePage
│   │
│   └── server/                  # (was server/ + client/vite/*) Standalone Fastify + TS server
│       ├── package.json
│       ├── src/
│       │   ├── index.ts         # Entry point
│       │   ├── app.ts           # Fastify setup + static serving of apps/web/dist in prod
│       │   ├── config.ts        # Resolved paths (dbPath, modelsDir, catalogDir, pythonBin)
│       │   ├── plugins/
│       │   │   └── localOnly.ts # Single localhost Host + Origin + Sec-Fetch-Site guard
│       │   ├── db/              # Single SQLite connection, migrations, repositories
│       │   ├── lib/
│       │   │   └── python.ts    # .venv discovery + safe subprocess runner (was process.ts)
│       │   └── modules/         # Feature-scoped routes + services
│       │       ├── projects/    # GET/POST/PATCH/DELETE /api/projects
│       │       ├── images/      # Folder picker grants, list, thumbnails, bytes
│       │       ├── annotations/ # GET/PUT annotations (split out of project-images)
│       │       ├── models/      # Catalog + models/ scan (replaces virtual:model-folders)
│       │       ├── device/      # SystemInspector, DiagnosticsRunner (/api/system, /api/diagnostics)
│       │       └── jobs/        # (Future) Long-running job queue + SSE for training/export
│       └── test/
│
├── packages/
│   └── shared/                  # `@scope/shared` — zero Node/DOM dependencies
│       ├── package.json
│       └── src/
│           ├── project.ts       # Project, ProjectDirectory, DirectoryAccess schemas
│           ├── annotation.ts    # Box, ImageSource, Annotation schemas
│           ├── model.ts         # ModelInfo, SupportStatus, catalog schemas
│           ├── device.ts        # SystemInfo, DiagnosticsReport, DiagnosticsPlan schemas
│           └── index.ts
│
├── python/                      # Unified Python workspace
│   ├── pyproject.toml           # Single dependency & test config
│   ├── scope_common/            # Shared commands.py, status.py, privacy.py
│   ├── vision/
│   ├── computer_diagnostics/
│   ├── file_manager/
│   └── training/                # (Future) Ultralytics YOLO training/inference & dataset export
│
├── catalog/                     # (was model-info/) Static, git-tracked model catalog JSONs
├── assets/                      # (was icon/) Source icons & static brand assets
├── models/                      # Local downloaded/trained weights
├── data/                        # Local runtime SQLite DB & user data
└── docs/                        # Project documentation
```

## Architectural rules

- **Single localhost security boundary:** Enforce loopback `Host`, `Origin`, and `Sec-Fetch-Site` checks in one Fastify plugin (`plugins/localOnly.ts`) instead of repeating checks across route handlers.
- **Single SQLite handle:** Open `data/.scope/projects.sqlite` once in `apps/server/src/db/` and share repositories across modules.
- **Strict contract ownership:** All Zod schemas and API DTOs live in `@scope/shared` with no Node or DOM imports. Neither `apps/web` nor `apps/server` reaches into the other's `src/`.
- **Frontend feature boundaries:** `shared/` never imports from `features/`. Features import only from `shared/`, `@scope/shared`, or another feature's explicit public `index.ts`.
- **State separation:** Use TanStack Query for server-owned data and polling (projects, models, images, training runs); keep Zustand for local UI state (annotator zoom/pan/selection, model list filters, device consent).
- **Route-level code splitting:** Lazy-load heavy tabs (`GraphTab`, `AnnotationTab`, `DevicePage`) in `apps/web/src/app/` to reduce initial bundle size.

## Phases

### 08.1 · Workspace and shared contracts

- [ ] Add root `package.json`, `pnpm-workspace.yaml`, and `tsconfig.base.json`.
- [ ] Create `packages/shared` (`@scope/shared`) with zero Node/DOM dependencies.
- [ ] Move shared Zod schemas and types (`projectSchema`, `annotationSchema`, `modelInfoSchema`, `server/src/types.ts`, `device/diagnostics.ts`) into `packages/shared/src/`. Move `sampleProjects.ts` to the server, its only user.
- [ ] Update client, server, and contract tests to import from `@scope/shared`. Verify `pnpm typecheck`, `pnpm build`, and `node --test server/test/*.test.ts`.

### 08.2 · Extract standalone Fastify server

- [ ] Create `apps/server` with its own `package.json` and `tsconfig.json` (Fastify + TypeScript).
- [ ] Move `server/src/` and `server/test/` into `apps/server/`. Move `merge.test.ts` to the web app, since it tests `client/src/device/merge.ts`. Its last group runs the real Python report, so give it a recorded report or keep that group in the server’s contract test.
- [ ] Port the Vite middleware (`projects.ts`, `project-images.ts`, `system-info.ts`, `model-folders.ts`) into Fastify modules (`projects`, `images`, `annotations`, `models`, `device`) behind a single `localOnly.ts` plugin and a single shared SQLite repository.
- [ ] Replace `virtual:model-folders` and direct `model-info/` bundling with `GET /api/models`.
- [ ] Keep the `SCOPE_PROJECT_DB` override, and keep the database files out of anything the web server can serve.
- [ ] Simplify `vite.config.ts` to React, Tailwind, and an `/api` proxy to Fastify. Add root `pnpm dev` to run web and server together, and configure Fastify to serve `apps/web/dist` in production.
- [ ] Verify all existing endpoints, localhost origin rejections (403), SQLite persistence, and Device diagnostics consent flows.

### 08.3 · Feature-slice the frontend

- [ ] Move `client/` to `apps/web/` and update workspace scripts and documentation references.
- [ ] Group `apps/web/src/` into `app/`, `shared/`, and `features/*` (`projects`, `models`, `annotation`, `preprocess`, `graph`, `training`, `device`, `settings`, `guide`).
- [ ] Add `apps/web/src/shared/api/` for typed API requests.
- [ ] Lazy-load `GraphTab`, `AnnotationTab`, and `DevicePage` routes and measure the resulting chunk sizes.
- [ ] Verify desktop and phone layouts, keyboard focus, and all existing user flows.

### 08.4 · Consolidate Python workspace and root cleanup

- [ ] Create `python/` with a single `pyproject.toml` and move `vision/`, `computer_diagnostics/`, `file_manager/`, and `dataset_export/` under it.
- [ ] Merge the two `commands.py` runners into `python/scope_common/`. The `status.py` helpers return different results (`denied` and `conflict` in one, `skipped` and timings in the other), so share only the common base and keep both report formats unchanged.
- [ ] Update `apps/server/src/lib/python.ts` to invoke Python modules with `PYTHONPATH=python` (or editable install in `.venv`).
- [ ] Rename `model-info/` to `catalog/` and `icon/` to `assets/`, updating `apps/server/src/config.ts` and docs.
- [ ] Run all Python unit tests (`vision`, `computer_diagnostics`, `file_manager`) and Node-to-Python contract tests.

## Acceptance and recovery

- Root `pnpm dev`, `pnpm build`, `pnpm typecheck`, `pnpm test`, and Python `unittest` suites all pass from the repository root.
- Existing `data/.scope/projects.sqlite` opens without data loss; projects, annotations, models, and Device diagnostics behave identically before and after each phase.
- Production build runs directly from `apps/server` serving `apps/web/dist` without Vite.
- Update [ARCHITECTURE.md](../ARCHITECTURE.md), [DEVELOPMENT.md](../DEVELOPMENT.md), [DECISIONS.md](../DECISIONS.md), [CLAUDE.md](../../CLAUDE.md), and [MEMORY.md](../memory/MEMORY.md) as each phase lands.

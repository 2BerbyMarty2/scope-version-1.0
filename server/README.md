# server

The S.C.O.P.E. server: Fastify, this computer only. `src/app.ts` runs the `/api` handlers in `src/routes/` (full reference in [API Documentation](../docs/api/README.md)) and serves `client/dist/`; `src/index.ts` listens on `SCOPE_PORT` (5174) on 127.0.0.1 and ::1; `src/config.ts` reads `SCOPE_ROOT` and `SCOPE_PROJECT_DB`. From the repository root, install once with `corepack pnpm install`, then build with `corepack pnpm build` and serve with `corepack pnpm start`, or `corepack pnpm dev`, which also starts Vite.

- `src/Workspace.ts` decides which folder holds the database and whether to trust it, `src/WorkspaceHost.ts` holds the routes that need it, and `src/routes/workspace.ts` serves `/api/workspace` (status, retry, locate, restore, create; the paths come only from the system pickers). `workspace.test.ts` covers missing, mismatched, moved and restored workspaces.
- `src/ProjectRepository.ts` is a facade over `src/db/` (`connection.ts`, `migrations.ts`, `projectsRepo.ts`, `annotationsRepo.ts`, `recipesRepo.ts`, `datasetsRepo.ts`, `bundlesRepo.ts`), storing projects, annotation classes, boxes, preprocessing recipes, managed datasets and exported datasets in SQLite (Node's built-in `node:sqlite`, so Node 24). It validates every write, rejects a stale annotation or recipe save, keeps every version of a recipe's steps, imports old browser projects, and backs the file up before a migration. Its schemas come from `shared/`; `src/sampleProjects.ts` has the projects a new database starts with. It also writes and reads project bundle files (`project-bundle.test.ts`); `src/routes/backup.ts` backs up the database.
- `src/http/guards.ts` and `src/http/grantStore.ts` hold shared localhost/same-origin checks, JSON parsing and in-memory folder grants. `src/ExportJobs.ts` runs dataset exports, deliveries and folder runs as jobs that outlive their request (`/api/exports/…`, handled by `routes/exports.ts` sharing the grant store with `routes/project-images.ts`); `src/ExportProposals.ts` holds what an agent proposed.
- `src/ProjectImages.ts` runs `python -m file_manager.project_images` to confirm a folder in the native picker, list images, and read thumbnails and image bytes. It checks the shape of every reply and turns failures into HTTP statuses.

- `src/SystemInspector.ts` reads the processor model, the exact memory, the graphics cards and their drivers, the free disk space and the Python / PyTorch install, by running fixed, read-only commands (no shell, nothing taken from a request, each with a time limit). It uses Node's own `os` and `statfs` where it can. Every reading says why it has no value (`missing` or `error`) instead of throwing, so one failing never stops the others.
- `src/DiagnosticsRunner.ts` runs the `computer_diagnostics` Python module (the top-level folder of that name) and hands back what it prints: a detailed report on this computer, and a plan that says what a report would run. It runs `python -m computer_diagnostics --plan`, then `--only <sections>` for the quick sections and again for the slow ones (the plan's `slow` flags decide which are which, so no list here can go stale), from the repository root with the project's `.venv` Python. The storage read also asks about the disk that holds the models folder (`modelsDir`, the server's own setting, passed as `--disk-of`), and `readSpeed()` runs the model timing (`--only inference_benchmark --inference-benchmark`, up to 100 s). The arguments are fixed and there is no shell; `--cameras` (opening a camera switches it on) and `--private` (host name, user name, IP addresses) are **never** passed, and nothing in a request can ask for them. It refuses an answer in a shape it doesn't know (`schema_version`).
- `src/ImagePreview.ts` runs preprocessing steps on one image with `python -m vision.project_preview`. It also returns the image's boxes where the steps moved them. It only accepts steps and settings the Preprocess panel can produce, and stops the program when the request is dropped.
- `src/ModelInference.ts` tries one detection model on one image with `python -m vision.project_predict`. The request names only the model id; the weights are the first `.pt` by name in `models/<id>/`, and their real path has to stay inside `models/` (loading a `.pt` can run code). `model-inference.test.ts` covers it with a fake process runner.
- `src/TrainingRuns.ts` starts and follows training runs (`server/src/routes/training.ts` serves it). Each run is a folder `<runsDir>/<id>/` holding a copy of the weights (`base.pt`), `config.json`, `pid`, `log.txt`, the worker's `status.json` and, once asked, `cancel`; the worker is `python -m vision.train_worker <folder>`, detached so it outlives the server. The database keeps only the request, so a run's state is always worked out from its folder: a dead process or a status older than 10 minutes reads as interrupted. One run is active at a time across projects, and a second cancel more than 10 seconds after the first kills the worker. `training-runs.test.ts` covers it with stand-in processes. `publish` adds a completed run's best weights to the model library (`POST /api/training/runs/<runId>/publish?project=<id>`, body `{name}`): the folder `models/<id from the name>/` is built hidden and renamed into place, its `model.json` records the `runId` (which is how a run knows it was published), and the model is assigned to the project. `history.test.ts` covers it. `resume` (`POST /api/training/runs/<runId>/resume`) starts the worker with `--resume` in the same folder, and `remove` (`DELETE /api/training/runs/<runId>`) sends the folder to the Trash through `file_manager/run_files.py`; `run-lifecycle.test.ts` covers both.
- `src/DatasetExport.ts` checks and writes YOLO, COCO JSON and Pascal VOC detection datasets with [dataset_export](../dataset_export/README.md). It reads the labels in one go, checks folder access, reports progress and records the finished export.
- `src/process.ts` is how these modules run a program (fixed arguments, a time limit, why it failed) and find Python (the `.venv` first).
- `shared/src/systemInfo.ts` holds the shapes they return (`SystemInfo`, `SystemPlan`, `DiagnosticsReport`, `DiagnosticsPlan`, …). The client imports it too. The details of each diagnostics section are checked on the client (`shared/src/diagnostics.ts`).

`server/src/routes/projects.ts` answers `/api/projects` and `server/src/routes/project-images.ts` answers `/api/project-images` (see the request table in [Architecture](../docs/ARCHITECTURE.md)), and `server/src/routes/system-info.ts` answers the Device page's calls:

| Call | Answers |
|---|---|
| `GET /api/system/plan` | The commands a read would run on this operating system, without running them. |
| `GET /api/system` | Reads the system now. The answer is kept for 30 seconds, one read runs at a time, and `?refresh=1` skips the kept answer. |
| `GET /api/diagnostics/plan` | What a diagnostics report would run, section by section (title, what it is, whether it is slow, the programs it runs), without running it. Asked for once and kept. |
| `GET /api/diagnostics?part=quick` | Reads the quick sections of the report (processor, memory, disks, network, battery, displays, packages, environment, OpenCV, the OpenCV speed test). About 1.5 s. |
| `GET /api/diagnostics?part=slow` | Reads the slow sections (graphics, development tools, PyTorch: they run many programs or import PyTorch). About 2 s warm, longer the first time. |
| `GET /api/diagnostics/speed` | Times a small YOLO model (YOLO11n through Ultralytics) on the processor and the graphics card. Several seconds (about 10 s on an Apple M3), so the page only calls it when the user presses "Run speed test". One runs at a time (a second call gets the same answer), and it is never kept. |

`part` has to be `quick` or `slow` (anything else is a 400). Each part is kept for 30 seconds and one read runs at a time, and `?refresh=1` skips the kept answer, as for `/api/system`.

The Device calls are GET only. Every route answers only this computer's own page: the `Host` header has to be localhost, and a request the browser marks `Sec-Fetch-Site: cross-site` or `same-site` gets a 403, so another website can't read it. Project changes, annotation saves, previews and opening the folder picker also need an `Origin` that matches the host.

The files are plain TypeScript that Node runs as it is (no enums, no parameter properties, `import type` for types, `.ts` in relative imports), which `erasableSyntaxOnly` in `client/tsconfig.node.json` enforces. To try the inspector on its own:

```bash
node --input-type=module -e "
import { SystemInspector } from './server/src/SystemInspector.ts'
const i = new SystemInspector({ projectRoot: process.cwd(), modelsDir: 'models' })
console.log(JSON.stringify(await i.readAll(), null, 2))"
```

The inspector looks for the project's own `.venv` Python first, since that is what the server will use to run models.

The tests use Node's own test runner, which runs the TypeScript as it is (no extra package). From the repository root:

```bash
node --test server/test/*.test.ts
```

`project-repository.test.ts` covers saving, import, stale annotation saves, recipes and migration on temporary databases. `project-images.test.ts` runs the real Python bridge on temporary images and is skipped without the `.venv`. `dataset-export.test.ts` exports saved annotations and checks refused requests. `image-preview.test.ts` checks colors, orientation, refused steps, the failing step's name and cancellation. `preprocess.contract.test.ts` runs every step the Preprocess panel can add through the real `vision` pipeline and is skipped without the `.venv`. `DiagnosticsRunner.test.ts` uses a fake process runner (which arguments are passed, that cameras and private details never are, Python fallbacks, failures, a report in the wrong shape). `diagnostics.contract.test.ts` runs the real Python module and checks that the page's schemas understand every section it prints, so the two can't drift apart unnoticed; it needs the project's `.venv` and is skipped without it. `merge.test.ts` checks which source wins on the Device page (Python over the server over the browser), that a missing or failing Python falls back rather than blanking a figure, and how a model timing becomes a speed-test result; its last group runs the real report and is skipped without the `.venv`.

## Model files

`ModelDownloads.ts` fetches the weights named in a catalog entry's `download` block into a hidden folder in `models/`, checks size and SHA-256, then moves them into place. `ModelFiles.ts` imports, renames and removes (to the Trash). Routes are in `server/src/routes/models.ts`.

## Agent access

`src/mcp/index.ts` is an MCP program an agent app starts over stdio. It exposes seven read-only tools, including `check_dataset`. Look and train adds `propose_dataset_export` plus tools to start, cancel and publish training. An export proposal waits for review and destination selection in Overview. The program calls the running server at `/api/agent/*` (`src/routes/agent.ts`; reply shapes in `shared/src/agentSchema.ts`). Those routes need the key from `agent.json` beside the database (`src/AgentAccess.ts`), refuse requests with `Origin` or `Sec-Fetch-Site`, and answer nothing while the level is off, which is the default. The `POST` routes for training need the level `train` and go through the same `TrainingRuns` as the app; an agent can't force a stuck worker to stop. Replies hold no paths, descriptions or image names; training output is cleaned by `src/redact.ts`, as well as free text can be. A program running as the same user can still read the key and the database.

Turn access on in the app: Settings, Agent access. The same section shows the Claude Code command and the Claude Desktop settings for this computer (`client/src/data/agentSetup.ts`; `GET /api/agent-access` supplies the Node and script paths and any non-default `SCOPE_*` values, to the app's own page only).

It reads `SCOPE_ROOT`, `SCOPE_PROJECT_DB` and `SCOPE_PORT` like the server, so give it the same values. `agent.test.ts` covers the routes and starts the real program; `agent-setup.test.ts` covers the setup text.

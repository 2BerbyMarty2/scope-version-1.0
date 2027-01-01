# Models & Training API

Covers local model folder discovery, verified catalog weight downloads, local `.pt` weight imports, model renaming/removal, and detached YOLO training runs.

---

## Model Folders

- **Route handler:** [`server/src/routes/model-folders.ts`](../../server/src/routes/model-folders.ts)
- **Availability:** **Always available** (answered even without an open workspace).

### `GET /api/model-folders`
Scans `models/*` on disk and returns folder names, file names/sizes, and each folder's parsed `model.json` (never reads weights files).
- **Returns:** `200 ModelFolder[]` (`{ id, files: [{ name, size }], info: unknown | null, error: string | null }`).

---

## Model Downloads & Local Model Files

- **Route handler:** [`server/src/routes/models.ts`](../../server/src/routes/models.ts)
- **Services:** [`server/src/ModelDownloads.ts`](../../server/src/ModelDownloads.ts), [`server/src/ModelFiles.ts`](../../server/src/ModelFiles.ts)
- **Schemas:** [`shared/src/modelFilesSchema.ts`](../../shared/src/modelFilesSchema.ts)
- **Availability:** Requires open workspace. Mutations require same-origin `Origin`.

| Method & Path | Request | Response | Notes |
| --- | --- | --- | --- |
| `GET /api/models/downloads` | — | `200 Download[]` | Active and recent catalog downloads in the current server session (`{ modelId, state, received, total, error }`). |
| `POST /api/models/downloads` | `{ "modelId": "yolo11n" }` | `202 Download` | Starts or queues downloading weights from the catalog entry's pinned `github.com/ultralytics/assets` URL, verifying byte size and SHA-256 before moving into `models/<id>/`. |
| `DELETE /api/models/downloads/:id` | — | `200 Download` | Cancels an active or queued download and cleans up partial files. |
| `POST /api/models/import/choose` | — | `200 { file: ChosenFile \| null }` | Opens the native file picker for a `.pt` weights file (`{ token, name, bytes }`). |
| `POST /api/models/import` | `{ "token", "name", "basedOn", "trusted": true }` | `201 { "id": "<modelId>" }` | Copies the picked `.pt` file into `models/<id>/` with a `model.json`. Requires `trusted: true` because loading PyTorch `.pt` files can execute code. |
| `PATCH /api/models/:id` | `{ "name": "Leaf Detector v2" }` | `200 { "id", "name" }` | Renames a model that has its own `model.json` (`id` never changes). |
| `GET /api/models/:id/usage` | — | `200 ModelUsage` | Returns `{ projects: [{ id, name }], runs: number, active: boolean }` for removal confirmation. |
| `DELETE /api/models/:id` | — | `200 {}` | Moves `models/<id>/` to the OS Trash. Refused (`409`) while downloading or used by an active training run. |

---

## Training Runs

- **Route handler:** [`server/src/routes/training.ts`](../../server/src/routes/training.ts)
- **Service:** [`server/src/TrainingRuns.ts`](../../server/src/TrainingRuns.ts)
- **Schemas:** [`shared/src/trainingSchema.ts`](../../shared/src/trainingSchema.ts)
- **Availability:** Requires open workspace. Mutations require same-origin `Origin`.

Each run executes in a detached Python worker (`python -m vision.train_worker <runsDir>/<runId>`) so training continues even if the S.C.O.P.E. server restarts. SQLite stores only the initial request; live state (`queued`, `running`, `cancelling`, `cancelled`, `failed`, `interrupted`, `completed`) is derived from the run folder on disk. Only **one** run may be active at a time across all projects.

Every endpoint requires `?project=<projectId>`.

### `GET /api/training/runs?project=<projectId>`
Returns `200 Run[]`, newest first (includes `state`, `epoch`, `epochs`, `metrics`, `device`, `publishedAs`, `resumable`, `diskBytes`, `startedBy`).

### `POST /api/training/runs?project=<projectId>`
Validates the exported YOLO dataset and base weights, copies `base.pt` into the run folder, and launches the detached worker.
- **Body (`TrainingRequest`):**
  ```json
  {
    "exportId": "<saved-export-id>",
    "modelId": "yolo11n",
    "epochs": 50,
    "imageSize": 640,
    "batch": 8,
    "device": "auto",
    "seed": 0
  }
  ```
  Constraints: `epochs` `1–1000`; `imageSize` `64–2048` (multiple of 32); `batch` `1–256`; `device` `"auto" | "cpu" | "gpu"`.
- **Returns:** `201 Run`
- **Errors:** `400` invalid settings or non-YOLO/untrainable dataset; `404` missing project/export/model; `409` another training run is already active.

### `GET /api/training/runs/:id?project=<projectId>`
Returns `200 RunDetail` (all `Run` fields plus `log`, the tail of `log.txt`).

### `DELETE /api/training/runs/:id?project=<projectId>`
Deletes the run record from SQLite and moves `<runsDir>/<id>/` to the OS Trash.
- **Returns:** `200 {}`
- **Errors:** `409` if the run is currently active.

### `POST /api/training/runs/:id/resume?project=<projectId>`
Relaunches the worker with `--resume` from the run's saved `last.pt` checkpoint.
- **Returns:** `200 Run`
- **Errors:** `409` if another run is active or this run is not resumable.

### `POST /api/training/runs/:id/cancel?project=<projectId>`
Requests a graceful stop by writing `cancel` into the run folder. Calling cancel a **second time more than 10 seconds later** kills the worker process.
- **Returns:** `200 Run`

### `POST /api/training/runs/:id/publish?project=<projectId>`
Copies a completed run's best weights into `models/<slug-from-name>/` with a `model.json` referencing `runId`, and assigns the new model to the project.
- **Body:** `{ "name": "Leaf Detector v1" }` (`1–60` chars)
- **Returns:** `200 Run` (with `publishedAs` populated)
- **Errors:** `400` invalid name; `409` run not completed, missing weights, or model ID already exists.

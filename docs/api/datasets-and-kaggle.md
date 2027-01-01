# Managed Datasets & Kaggle API

- **Route handler:** [`server/src/routes/datasets.ts`](../../server/src/routes/datasets.ts)
- **Services:** [`server/src/DatasetImports.ts`](../../server/src/DatasetImports.ts), [`server/src/KaggleAdapter.ts`](../../server/src/KaggleAdapter.ts)
- **Schemas:** [`shared/src/managedDataSchema.ts`](../../shared/src/managedDataSchema.ts)
- **Availability:** Requires open workspace. Mutations require same-origin `Origin`.

Managed datasets are project-owned copies stored under `<workspace>/projects/<projectId>/datasets/<datasetId>/files/`. Across image, annotation, summary, and export routes they are addressed as `directory = "dataset:<datasetId>"`.

---

## Managed Datasets & Files

### `GET /api/projects/:projectId/datasets`
Lists all `ready` managed datasets for the project, newest first.
- **Returns:** `200 ManagedDataset[]` — includes live `reviewedCount`, `emptyCount`, `boxCount`, `duplicateOfIds` (same content SHA-256 fingerprint), `labelFileCount` (inert `.txt` YOLO label candidates), and derived-dataset provenance (`parentDatasetId`, `recipeId`, `recipeName`, `recipeRevision`).

### `PATCH /api/projects/:projectId/datasets/:datasetId`
Renames a managed dataset.
- **Body:** `{ "name": "Training Set v2" }` (`1–80` chars)
- **Returns:** `200 ManagedDataset`

### `DELETE /api/projects/:projectId/datasets/:datasetId`
Moves the dataset folder to the OS Trash (recoverable) and removes its SQLite index and annotations.
- **Returns:** `200 {}`
- **Errors:** `404` missing dataset; `409` if the project has an active training, import, or export job.

### `GET /api/projects/:projectId/datasets/:datasetId/files`
Lists all indexed files inside the managed dataset.
- **Returns:** `200 ManagedDatasetFile[]` (`{ id, datasetId, projectId, relPath, kind: "image" | "other", size, sha256 }`).

### `PATCH /api/projects/:projectId/datasets/:datasetId/files/:fileId`
Renames a single file inside its subfolder on disk and updates its annotation key atomically.
- **Body:** `{ "newName": "frame_001.jpg" }` (`1–200` chars; filename only, no path separators)
- **Returns:** `200 ManagedDatasetFile`
- **Errors:** `400` invalid filename; `404` missing file; `409` target name already exists.

---

## Import, Migration & Derivation Jobs

Imports copy or extract into a staging directory first, hash files, and move into place atomically so failed/cancelled imports leave no half-written datasets.

### `POST /api/projects/:projectId/datasets/scan-local`
Opens the native folder picker and runs a pre-import scan (supports nested subfolders and identical basenames in different subfolders).
- **Returns:** `200 LocalImportScan` (`{ token, suggestedName, folderName, images, otherFiles, bytes, freeBytes, folders, excluded, excludedExamples, unsupportedExtensions, labelCandidates }`) or `{ "cancelled": true }`.

### `POST /api/projects/:projectId/datasets/import-local`
Starts a staged local folder copy & indexing job.
- **Body:** `{ "token": "<scan-token>", "name": "Camera Trap Batch 1" }`
- **Returns:** `202 ImportJob`

### `POST /api/projects/:projectId/datasets/import-kaggle`
Downloads a pinned Kaggle dataset version, runs hardened ZIP extraction (zip-slip/symlink/bomb protections), and indexes files.
- **Body (`StartKaggleImportRequest`):**
  ```json
  {
    "owner": "owner-slug",
    "slug": "dataset-slug",
    "version": 3,
    "name": "Kaggle Dataset",
    "license": "CC0: Public Domain",
    "url": "https://www.kaggle.com/datasets/owner-slug/dataset-slug",
    "expectedBytes": 52428800
  }
  ```
- **Returns:** `202 ImportJob`

### `POST /api/projects/:projectId/datasets/migrate-linked`
Copies an external linked project directory into managed project storage, remapping existing annotations and graph node references to `dataset:<newId>`.
- **Body:** `{ "directoryId": "dir-1", "name": "Migrated Folder", "removeLink": false }`
- **Returns:** `202 ImportJob`

### `POST /api/projects/:projectId/datasets/derive`
Materializes a new derived processed managed dataset by applying a saved preprocessing recipe revision to an existing managed dataset, recording provenance (`parentDatasetId`, `recipeId`, `recipeRevision`) so Output prevents accidental double-processing.
- **Body:** `{ "sourceDatasetId": "ds-1", "recipeId": "rec-1", "recipeRevision": 2, "name": "Resized 640" }`
- **Returns:** `202 ImportJob`

### `GET /api/projects/:projectId/datasets/jobs`
Lists import/migration/derivation jobs for the project (`200 ImportJob[]`).

### `POST /api/projects/:projectId/datasets/jobs/:jobId/cancel`
Cancels an active job and cleans up its staging directory. Returns `200 ImportJob`.

### `POST /api/projects/:projectId/datasets/jobs/:jobId/retry`
Retries a `failed` or `cancelled` job. Returns `202 ImportJob`.

---

## Validated YOLO Label Import

Inert `.txt` files inside a managed dataset are never auto-applied on import; the user previews, validates, and explicitly maps classes first.

### `GET /api/projects/:projectId/datasets/:datasetId/yolo-labels/preview`
Scans `.txt` files, validates normalized YOLO detection coordinates, matches images by relative path/stem, and compares discovered class indices against existing project classes.
- **Returns:** `200 YoloLabelPreview` (`{ datasetId, matchedImages, alreadyReviewedMatches, emptyLabelFiles, totalBoxes, unmatchedLabelFiles, invalidFiles, discoveredClasses, existingClasses }`).

### `POST /api/projects/:projectId/datasets/:datasetId/yolo-labels/apply`
Applies mapped YOLO labels into SQLite.
- **Body (`ApplyYoloLabelsRequest`):**
  ```json
  {
    "classMap": {
      "0": { "mode": "existing", "classId": "cls-1" },
      "1": { "mode": "new", "name": "Scratch" },
      "2": { "mode": "skip" }
    },
    "overwriteReviewed": false,
    "markEmptyAsReviewed": false
  }
  ```
- **Returns:** `200 ApplyYoloLabelsReply` (`{ appliedImages, skippedReviewed, boxesAdded, classesCreated }`).

---

## Kaggle Browsing

Kaggle credentials (`KAGGLE_USERNAME` + `KAGGLE_KEY` env vars, or `~/.kaggle/kaggle.json`) stay strictly on the server and are never exposed in any response. All Kaggle requests abort if the client disconnects.

### `GET /api/kaggle/status`
Checks whether Kaggle credentials are configured on this machine.
- **Query:** `?verify=1` *(optional)* — performs a live connectivity probe against the Kaggle API.
- **Returns:** `200 KaggleConnectionStatus` (`{ configured, source: "env" | "file" | "none", hint, verified?, reachable?, message? }`).

### `GET /api/kaggle/search`
Searches Kaggle datasets.
- **Query parameters:**
  - `search` (string, max 200 chars, default `""`)
  - `page` (int `1–200`, default `1`)
  - `sortBy`: `hottest` | `votes` | `updated` | `active` | `published` (default `hottest`)
  - `license`: `all` | `cc` | `gpl` | `odb` | `other` (default `all`)
  - `maxSizeMb`: int `0–1000000` (default `0`, no limit)
- **Returns:** `200 KaggleSearchReply` (`{ datasets: KaggleDatasetSummary[], page, hasMore }`).

### `GET /api/kaggle/datasets/:owner/:slug`
Inspects a specific Kaggle dataset before downloading.
- **Returns:** `200 KaggleDatasetDetail` — includes `description`, `files[]`, `fileCount`, `supportedImageCount`, `hasSupportedImages`, `estimatedArchiveBytes`, `estimatedRequiredBytes`, and `freeBytes`.
- **Errors:** `400` invalid `owner`/`slug` format.

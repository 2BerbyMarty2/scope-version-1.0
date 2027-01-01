# Project Images, Annotations & Exports API

- **Route handlers:** [`server/src/routes/project-images.ts`](../../server/src/routes/project-images.ts), [`server/src/routes/exports.ts`](../../server/src/routes/exports.ts)
- **HTTP helpers:** [`server/src/http/guards.ts`](../../server/src/http/guards.ts), [`server/src/http/grantStore.ts`](../../server/src/http/grantStore.ts)
- **Services:** [`ProjectImages.ts`](../../server/src/ProjectImages.ts), [`ProjectSummary.ts`](../../server/src/ProjectSummary.ts), [`ImagePreview.ts`](../../server/src/ImagePreview.ts), [`ModelInference.ts`](../../server/src/ModelInference.ts), [`DatasetExport.ts`](../../server/src/DatasetExport.ts), [`DeliveryExport.ts`](../../server/src/DeliveryExport.ts), [`BatchPreprocess.ts`](../../server/src/BatchPreprocess.ts), [`ExportJobs.ts`](../../server/src/ExportJobs.ts)
- **Schemas:** [`annotationSchema.ts`](../../shared/src/annotationSchema.ts), [`summarySchema.ts`](../../shared/src/summarySchema.ts), [`predictionSchema.ts`](../../shared/src/predictionSchema.ts), [`datasetSchema.ts`](../../shared/src/datasetSchema.ts), [`deliverySchema.ts`](../../shared/src/deliverySchema.ts), [`batchSchema.ts`](../../shared/src/batchSchema.ts)
- **Availability:** Requires open workspace. Mutations require same-origin `Origin`.

## Grant Model

Folder reads and writes use short-lived in-memory UUID **grants** (capped at 128 per map):
- **Read grants** come from `POST /choose` (native picker) or `POST /restore` (remembered linked folder or managed dataset `dataset:<id>`).
- **Destination (write) grants** come only from `POST /choose-destination` and are stored in a separate map so they never grant read access.
- Always release grants when done (`DELETE /api/project-images/grant?grant=<uuid>`).

---

## Folder Pickers & Grants

| Method & Path | Query | Response | Notes |
| --- | --- | --- | --- |
| `POST /api/project-images/pick-directory` | `?start=<path>` *(optional)* | `200 { path }` or `{ cancelled: true }` | Opens native picker for assigning a directory to a project. `409` if picker already open. |
| `POST /api/project-images/choose-destination` | `?start=<path>` *(optional)* | `200 { path, grant }` or `{ cancelled: true }` | Opens native picker and issues a write-only destination `grant`. |
| `POST /api/project-images/choose` | `?path=<path>&project=<id>&directory=<dirId>` | `200 { grant, remembered: boolean }` | Confirms an assigned folder in the native picker; remembers it in SQLite when `project` + `directory` match a readable directory. |
| `GET /api/project-images/remembered` | `?project=<id>` | `200 { directories: string[] }` | Lists ready managed dataset IDs (`dataset:<id>`) plus remembered linked directory IDs. |
| `DELETE /api/project-images/remembered` | `?project=<id>&directory=<dirId>` | `200 {}` | Forgets a remembered linked folder and revokes all active read grants for it. |
| `POST /api/project-images/restore` | `?project=<id>&directory=<dirId>` | `200 { grant }` or `{}` | Reopens a managed dataset (`dataset:<id>`) or remembered linked folder as a read-only grant without opening a picker. |
| `DELETE /api/project-images/grant` | `?grant=<uuid>` | `200 {}` | Releases a read or destination grant. |

---

## Browsing, Dashboard Summary & Annotations

### `GET /api/project-images/summary`
- **Query:** `?project=<projectId>`
- **Returns:** `200 ProjectSummary` (`{ classes, labeledImages, emptyImages, boxes, folders: [{ directoryId, images, reviewed, needsCheck }] }`). Uncountable folders return `null`, never `0`.

### `GET /api/project-images/list`
Lists a page of images from a granted folder (max 12 concurrent reads; `503` if saturated).
- **Query:**
  - `grant` *(required)* — active read grant UUID
  - `offset` — integer offset (default `0`)
  - `project`, `directory` *(optional)* — attach review badges and reconnect detached labels for renamed/moved files
  - `anchor`, `delta` (`-1` | `0` | `1`) *(optional)* — navigate relative to a current image
  - `filter`: `all` | `unreviewed` | `reviewed` *(optional)* — filters thumbnail pages while preserving global indices
- **Returns:** `200` paged image list (`images`, `next`, `offset`, `total`, `matching`, `reviewed`, `needsCheck`, `selected`, `selectedIndex`).

### `GET /api/project-images/thumbnail` & `GET /api/project-images/image`
Streams image bytes (`Content-Type: image/*`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`).
- **Query:** `?grant=<uuid>&name=<relPath>&fingerprint=<64-hex>` (`fingerprint` optional; verifies file hasn't changed).

### `GET /api/project-images/annotations`
- **Query:** `?grant=<uuid>&name=<relPath>&project=<id>&directory=<dirId>`
- **Returns:** `200 ImageAnnotations` (`{ fingerprint, sourceRevision, width, height, revision, classes, boxes, reviewed, sourceChanged }`). Copies detached labels automatically when content fingerprint matches.

### `PUT /api/project-images/annotations`
Saves classes and bounding boxes atomically with optimistic concurrency.
- **Query:** `?grant=<uuid>&name=<relPath>&project=<id>&directory=<dirId>`
- **Body (`annotationSave`):**
  ```json
  {
    "revision": 3,
    "reviewed": true,
    "fingerprint": "<64-char sha256>",
    "classes": [{ "id": "cls-1", "name": "Leaf", "color": "#22c55e" }],
    "boxes": [{ "id": "box-1", "classId": "cls-1", "x": 0.1, "y": 0.2, "width": 0.3, "height": 0.4 }]
  }
  ```
- **Returns:** `200 { "revision": 4 }`
- **Errors:** `400` invalid boxes/classes; `403` invalid/revoked grant; `409` stale `revision`, changed `fingerprint`, or removing a class still referenced on another image.

---

## Preprocessing Preview, Inference & Pre-Export Checks

### `POST /api/project-images/preview`
Runs preprocessing steps on one image via `python -m vision.project_preview` without writing to disk (max 4 concurrent; aborts on disconnect).
- **Query:** `?grant=<uuid>&name=<relPath>&fingerprint=<64-hex>`
- **Body:** `{ "steps": PipelineStep[], "boxes"?: Box[] }`
- **Returns:** `200 ImagePreview` (`{ width, height, base64, stretched?, boxes: (PreviewBox | null)[] }`).

### `POST /api/project-images/predict`
Runs local YOLO detection inference via `python -m vision.project_predict` (single-flight; `503` if another prediction is running; aborts on disconnect).
- **Query:** `?grant=<uuid>&name=<relPath>&fingerprint=<64-hex>`
- **Body:** `{ "modelId": "yolo11n" }`
- **Returns:** `200 Prediction` (`{ modelId, revision, device, ms, width, height, classes, boxes }`).

### `POST /api/project-images/dataset-check`
Reconnects moved files and checks export readiness.
- **Body:** `{ "project": "<id>", "sources": [{ "directory": "<dirId>", "grant": "<uuid>" }] }`
- **Returns:** `200 DatasetCheck` (`{ labeled, empty, unreviewed, problemCount, problems, classes }`).

### `POST /api/project-images/delivery-preview`
Previews named output filenames, layout collisions, byte estimates, and boxes cut/dropped by a preprocessing recipe.
- **Body:** `DeliveryPreviewRequest` (`project`, `sources`, `content: "both" | "images" | "labels"`, `recipe`, `folderName`, `layout: "flat" | "by-folder"`, `pattern`, `startIndex`, `padding`, `skipProblems?`).
- **Returns:** `200 DeliveryPreview`.

### `POST /api/project-images/find-exports`
Scans a granted folder for existing S.C.O.P.E. dataset exports and adds them to the project's exports list.
- **Body:** `{ "project": "<id>", "directory": "<dirId>", "grant": "<uuid>" }`
- **Returns:** `200 { "added": number, "skipped": number }`

### `POST /api/project-images/reveal-export`
Reveals a recorded export folder in Finder / Explorer (path comes from SQLite, never the request).
- **Query:** `?project=<id>&export=<exportId>`
- **Returns:** `200 {}` (`404` if folder is no longer on disk).

---

## Export Jobs, Deliveries & Proposals (`/api/exports/*`)

One job runs at a time in server memory (`409` if busy). Completed dataset exports are persisted to SQLite.

| Method & Path | Query / Body | Response | Notes |
| --- | --- | --- | --- |
| `POST /api/exports/jobs` | `DatasetExportRequest` (`project`, `sources`, `destination: { grant } \| { inProject: true }`, `format: "yolo-detect" \| "coco-detect" \| "voc-detect"`, `split: { train, val, test }`, `seed`, `keepFrames`, `skipProblems`, `recipe`, `proposal?`) | `202 ExportJob<DatasetReply>` | Starts dataset export. Clears matching agent `proposal` if supplied. |
| `POST /api/exports/folder-runs` | `FolderRunRequest` (`project`, `source: { directory, grant }`, `destination: { grant }`, `steps`) | `202 ExportJob<FolderRunResult>` | Starts batch preprocessing on all images in a folder. |
| `POST /api/exports/deliveries` | `DeliveryExportRequest` (`DeliveryPreviewRequest` + `target: { kind: "project" } \| { kind: "folder", grant } \| { kind: "zip" }`, `confirmedAffectedReview?`, `expectedItems`) | `202 ExportJob<DeliveryResult>` | Starts named folder delivery, Save-in-project delivery, or ZIP build. |
| `GET /api/exports/deliveries/:zipId/download` | — | `200 application/zip` | Streams finished delivery ZIP as an attachment. `404` if expired/missing. |
| `GET /api/exports/jobs` | `?project=<id>` | `200 ExportJob[]` | Lists jobs for the project, newest first. |
| `GET /api/exports/jobs/:id` | — | `200 ExportJob` | Returns live job `state`, `phase`, `done`, `total`, `result`, `error`. |
| `POST /api/exports/jobs/:id/cancel` | — | `200 ExportJob` | Cancels an active export/delivery/preprocess job. |
| `GET /api/exports/proposals` | `?project=<id>` | `200 ExportProposal[]` | Lists pending agent-proposed dataset export settings for Overview review. |
| `DELETE /api/exports/proposals/:id` | `?project=<id>` | `200 {}` | Dismisses a pending export proposal. |

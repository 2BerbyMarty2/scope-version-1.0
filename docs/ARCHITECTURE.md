# Architecture

Deeper reference than the `## Architecture` section in [CLAUDE.md](../CLAUDE.md). Not loaded automatically — open this when a task actually touches the subsystem in question.

## The project model

The app is organized around **projects** (`services/project_store.py`, `data/projects.json`). Each project record has the same field shape the old single-global `settings.json` did — `selected_dataset_folder`, `export_location`, `class_labels`, `image_size`, `export_format`, `confidence_threshold`, `selected_video_path`, `active_model_path` — plus `id`, `name`, `task_type` (`detection` / `segmentation` / `classification`), and `created_at`. `services/json_settings.py` and `data/settings.json` are legacy: `project_store.list_projects()` reads `settings.json` exactly once, the first time `data/projects.json` doesn't exist yet, and wraps whatever was configured there into a first `"My Project"` (detection) record; nothing writes to `settings.json` anymore.

Only `task_type == "detection"` has a working Annotate/Train pipeline. Segmentation and classification projects can be created (the concept exists end-to-end in the data model and the overview UI) but their `/annotator/` and `/train/` pages render `task_type_stub.html` instead of the real tool — there's no polygon annotation UI, no classification labeling UI, and no non-detection export/training code yet.

The current project id lives in the URL, not in any server-side session or a hidden "active project" pointer — `/project/<project_id>/...` for pages, `/api/project/<project_id>/...` for most API routes. `templates/base.html` also drops it into `window.SCOPE_PROJECT_ID` (only when a `project` is in the render context) so each page's TypeScript can build its own fetch URLs from it — see `static/ts/base.ts`.

## Request flow

`app.py` owns all routes directly — no blueprints. Page routes render Jinja templates; `/api/*` routes return JSON except three that stream raw bytes (`/api/project/<id>/image_serve/`, `/api/training_report_image/`, `/api/project/<id>/annotated_image_serve/`) and one MJPEG stream (`/api/project/<id>/video_feed/`). Every route that touches the filesystem or a project record does so through a `services/` module — `app.py` itself has no direct file I/O beyond what those modules expose. Project-scoped routes resolve the project once via a small `_get_project_or_404(project_id)` helper at the top of the handler.

### Page routes

| Route | Renders | Notes |
|---|---|---|
| `/` | `overview.html` | Landing page: list, create, delete projects |
| `/project/<id>/` | `dashboard.html` | A project's dataset status, export, combined model-performance panel |
| `/project/<id>/annotator/` | `annotator.html` or `task_type_stub.html` | Canvas bounding-box editor; stub for non-detection projects |
| `/project/<id>/train/` | `train.html` or `task_type_stub.html` | Fine-tuning form + training history; stub for non-detection projects |
| `/performance/`, `/video/`, `/settings/` | — | Deprecated, 301-redirect to `/`. Each old setting now lives inline on the page that uses it: dataset/export paths and class labels on Annotate, video path on Dashboard's Model Performance section |

### API routes

Project-scoped: `/api/project/<id>/settings/` (GET/POST), `/api/project/<id>/active_model/` (POST), `/api/project/<id>/browse_folder/` (POST), `/api/project/<id>/dataset_summary/`, `/api/project/<id>/images/`, `/api/project/<id>/image_serve/` (raw bytes), `/api/project/<id>/annotations/` (GET/POST), `/api/project/<id>/export/` (POST), `/api/project/<id>/auto_detect/` (POST), `/api/project/<id>/sync_model_classes/` (POST), `/api/project/<id>/train/` (POST), `/api/project/<id>/train_status/`, `/api/project/<id>/annotated_image_serve/` (raw bytes), `/api/project/<id>/video_feed/` (MJPEG stream).

Project CRUD: `POST /api/projects/` (create), `DELETE /api/projects/<id>/` (delete — registry entry only, never touches the dataset folder or files on disk).

Global (no project dependency): `/api/models/`, `/api/pick_folder/`, `/api/pick_video_file/`, `/api/pick_model_file/` (native OS dialogs, return a path without saving it), `/api/training_report_image/` (already takes explicit `dir`/`f` params, plus its own `_report`-suffix directory-naming safety check).

`train_status` is namespaced under a project purely for routing consistency with the Train page that polls it — training itself is a single global job (only one run at a time across all projects, guarded by a lock in `yolo_training.py`), not actually keyed by project id.

## Services, in detail

### `project_store.py`
- `list_projects()` / `get_project(id)` / `create_project(name, task_type)` / `update_project(id, patch)` / `delete_project(id)` over `data/projects.json`.
- `create_project` generates `id` as `"proj_" + secrets.token_hex(4)` and seeds every other field from `PROJECT_DEFAULTS` (empty dataset folder, `class_labels: ["object"]`, etc).
- `_migrate_from_settings()` is the one-time legacy-settings wrap described above, mirroring the migration pattern `json_settings.load_settings()` already used for its own legacy file.

### `image_loader.py`
- `get_images_from_folder(folder_path)` — sorted filenames matching `.jpg/.jpeg/.png/.bmp/.webp`.
- `resolve_safe_path(folder_path, filename)` — resolves `filename` against `folder_path` and rejects anything that would escape it (`..`, absolute paths). Every route that serves a file by name from a dataset folder goes through this.
- `get_image_path(folder_path, filename)` — `resolve_safe_path` plus an existence check.

### `annotation_engine.py`
- `save_annotation` / `load_annotation` — read/write one YOLO `.txt` label file per image, alongside the image, via `resolve_safe_path`.
- `get_dataset_summary(folder_path, class_labels=None)` — counts annotated images and per-class box counts across the folder; backs the dashboard summary and the pre-training warning about too little/unbalanced data. `class_labels` is passed in by the caller (the owning project) rather than read from global settings.

### `json_settings.py`
- `load_settings` / `save_settings` / `update_setting` over the legacy `data/settings.json`. Only `load_settings` is still called anywhere (once, by `project_store`'s migration).

### `native_dialog.py`
- `pick_folder` / `pick_file` shell out to `osascript` (AppleScript) rather than using `tkinter`. Reason: `choose folder`/`choose file` then run as a separate OS process, so there's no thread-affinity requirement — `tkinter`/Cocoa would crash the whole process if invoked off the main thread, which Flask's request-handling threads always are. macOS-only.

### `training_history.py`
- `list_runs` / `append_run` over `data/training_history.json`, newest first, capped at 100 records (`MAX_RECORDS`). Not project-scoped — a shared log across every project's training runs.

### `yolo_inference.py`
- `get_yolo_model(model_path)` — loads and caches an Ultralytics `YOLO` instance per weights path in a module-level `_model_cache` dict, so repeated requests don't reload weights from disk.
- `list_available_models()` — lists `*.pt` under `models/`, shared across all projects.
- `detect_objects(image_path, model_path=None)` — normalized YOLO annotations (matching `annotation_engine`'s format) for the annotator's auto-detect. Callers now always pass the owning project's `active_model_path` explicitly.
- `annotate_frame(frame)` / `annotate_image_file(image_path)` — return a BGR array with boxes/labels/confidence drawn via Ultralytics' own `.plot()`; used by video streaming and the performance-preview image respectively. Both accept an explicit `conf` (the project's `confidence_threshold`); the internal fallback to `load_settings()` when `conf` is omitted is effectively dead code now that every call site passes it explicitly, but is harmless (a generic 0.25 default, not a source of cross-project data leakage) so it was left in place.
- `ultralytics` is imported lazily inside these functions (not at module load) since it's heavy and not always installed.

### `yolo_export.py`
- `export_yolo_dataset(folder_path, class_labels=None, export_location='', val_split=0.0)` — copies every annotated image/label pair into `export/images(/train,/val)/` and `export/labels(/train,/val)/`, then writes `data.yaml`. `class_labels` and `export_location` are passed in by the caller (the owning project) rather than read from global settings.
- Below `MIN_IMAGES_FOR_SPLIT` (10) annotated images, a requested split is skipped — everything goes into one shared set instead — and a `warning` is returned to the caller rather than failing.
- Uses a fixed shuffle seed (`SPLIT_SEED = 42`) so the same dataset always splits the same way across runs.

### `yolo_training.py`
- `start_training(new_model_name, save_location, dataset_folder, ..., class_labels=None, export_location='', ...)` validates inputs (including that `dataset_folder` is non-empty — callers must resolve it before calling, there's no more silent fallback to a global setting), flips the module-level `_state["status"]` to `"running"` under `_lock` (rejecting a second concurrent call, regardless of project), then spawns `_run_training` as a daemon thread.
- `_state` (status/message/epoch/total_epochs/output_path/report_dir/metrics/history) is exactly what `GET /api/project/<id>/train_status/` returns via `get_status()` — a single global job, not project-keyed. `history` accumulates one `{"epoch": n, <metric>: value, ...}` point per completed epoch — the data exists for a per-epoch chart, but nothing currently reads it beyond the final row.
- `_run_training` sequence: `export_yolo_dataset(dataset_folder, class_labels=..., export_location=..., val_split=...)` the current annotations → load the base model (lazy `ultralytics` import) → `model.train(...)` with an `on_train_epoch_end` callback that appends to `_state["history"]` → parse `results.csv`'s last row for final metrics (`_parse_final_metrics`) → copy `best.pt` to the user's `save_location` under their chosen name → copy `results.png`/`confusion_matrix.png`/`results.csv` into a `<model>_report/` folder beside it → `training_history.append_run(...)` (always, even on failure, via `finally`) → delete the intermediate run directory under `runs/train_tmp/`.
- `METRIC_COLUMNS` maps a friendly metric name to the possible Ultralytics `results.csv` column names across versions (first match wins), used both for the live per-epoch snapshot and the final parse.

### `video_stream.py`
- `generate_annotated_stream(video_path)` — a generator yielding MJPEG multipart chunks; each frame goes through `yolo_inference.annotate_frame` before encoding. If inference fails on a frame, the raw frame is shown instead of killing the stream. Loops back to frame 0 at EOF when `loop=True` (the default).
- `get_video_info(video_path)` — reads resolution/fps/frame_count via OpenCV without decoding frames, used to validate a video file before streaming it.

## Annotator coordinate system

See [CLAUDE.md](../CLAUDE.md)'s "Annotator rendering" section for the canvas/image-layer/zoom-wrapper structure. Key point worth restating here: because canvas dimensions are set to the image's *native* resolution and CSS transforms handle zoom/pan, every annotation the frontend produces is already in native pixel space — no coordinate translation happens server-side. `annotation_engine.py` only ever deals with YOLO's normalized 0–1 coordinates; the frontend is responsible for the pixel ↔ normalized conversion before it POSTs to `/api/project/<id>/annotations/`.

## Training lifecycle (end to end)

1. User submits the Train form on `/project/<id>/train/` → `POST /api/project/<id>/train/` → `app.py` resolves the project, defaults `dataset_folder` to the project's own unless the form overrode it → `yolo_training.start_training(...)`.
2. Background thread exports the current dataset to a fresh `export/` directory (`yolo_export.export_yolo_dataset`, using the project's `class_labels`/`export_location`), including a train/val split if requested and enough images exist.
3. Base model loads, `model.train(...)` runs; each epoch's callback updates the in-memory `_state`, which the frontend polls every 2s via `GET /api/project/<id>/train_status/` (`static/ts/train.ts`, `setInterval`).
4. On success: best weights copied to the user's chosen name/location, diagnostic plots preserved in a sibling `_report/` folder, a record appended to `data/training_history.json`.
5. On failure: the exception message becomes both `_state["message"]` and the history record's `message`, `status` is `"error"`.
6. Either way, the temporary Ultralytics run directory under `runs/train_tmp/` is deleted — only the copied weights and report folder persist.

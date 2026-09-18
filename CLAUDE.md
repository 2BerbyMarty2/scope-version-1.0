# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

S.C.O.P.E. (Smart Custom Object Project Environment) — a local, database-free Flask web app for building YOLO object-detection datasets: import images, draw bounding boxes manually or via automated YOLO inference, and export in YOLO-compliant format. It also supports fine-tuning YOLO models on the annotated dataset and previewing detection on a local video file. The app is organized around **projects** — each with its own task type (detection / segmentation / classification), dataset folder, and model; only detection has a working pipeline today, the other two task types exist in the data model but their Annotate/Train pages are placeholders. No database — state lives in per-project records under `data/projects.json` and the local filesystem.

## Commands

```bash
# setup
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt      # flask, pyyaml, opencv-python-headless
npm install                          # installs typescript (dev dependency only)

# run the app (serves on http://127.0.0.1:5050/)
.venv/bin/python app.py

# compile TypeScript -> static/js (required after any static/ts/*.ts change)
npm run build
npm run watch                        # tsc in watch mode during frontend work
```

Note: `requirements.txt` does not pin `ultralytics`, though `services/yolo_inference.py` and `services/yolo_training.py` depend on it — it must be installed separately in the venv.

There is no test suite (`npm test` is a placeholder) and no lint config.

Debug mode (Werkzeug debugger) is opt-in via `SCOPE_DEBUG=1` env var and must stay off if the server is reachable beyond localhost, since it allows arbitrary code execution.

## Architecture

Flask backend + Jinja2 server-rendered templates (`templates/`, extending `base.html`) + vanilla TypeScript compiled to JS (no frontend framework, no state-management or charting library). Source of truth for frontend code is `static/ts/*.ts`; `static/js/*.js` is build output — always edit the `.ts` files and rebuild, never hand-edit the compiled JS.

- `app.py` — all Flask routes and JSON API endpoints live in this single file, thin: routes call into `services/` modules and render templates or return JSON. Page routes and most `/api/*` routes are project-scoped (`/project/<project_id>/...`, `/api/project/<project_id>/...`); a project is resolved once per request via `_get_project_or_404`. A handful of routes stay unscoped because they're genuinely global: `/api/models/`, `/api/pick_folder/`, `/api/pick_video_file/`, `/api/pick_model_file/`, `/api/training_report_image/`.
- `services/` — modular backend logic, one concern per file:
  - `project_store.py` — read/write for `data/projects.json` (the list of projects: task type, dataset folder, export location, class labels, model, etc). One-time migration on first read: wraps a pre-existing single-dataset `settings.json` into a first `"My Project"` (detection) record.
  - `image_loader.py` — scans/maps local image paths from a dataset folder.
  - `annotation_engine.py` — reads/writes YOLO-format `.txt` label files; computes dataset summary stats. Takes `class_labels` as a parameter (the caller's project) rather than reading global settings.
  - `yolo_inference.py` — wraps Ultralytics YOLO for automated bounding-box prediction; lists/selects available models.
  - `yolo_training.py` — runs model fine-tuning in a background daemon thread (only one run at a time, guarded by a lock, across all projects); exposes in-memory training status polled by the frontend via `/api/project/<project_id>/train_status/` (the job itself isn't project-keyed — only one runs at a time regardless of which project started it).
  - `yolo_export.py` — packages annotations into YOLO-format training sets. Takes `class_labels`/`export_location` as parameters rather than reading global settings.
  - `video_stream.py` — OpenCV-based MJPEG streaming of a local video file, running each frame through YOLO inference before encoding.
  - `training_history.py` — persists past training run records to `data/training_history.json`.
  - `json_settings.py` — read/write for the legacy `data/settings.json`; only still used by `project_store.py`'s one-time migration read.
  - `native_dialog.py` — native OS file/folder picker dialogs for the "browse" actions.
- `templates/` — `overview.html` (the landing page: list/create/delete projects), `dashboard.html` (a project's dataset status, export, model-performance panel), `annotator.html` (canvas-based bounding-box editor), `train.html` (fine-tuning form + training history table), `task_type_stub.html` (shown instead of Annotate/Train for non-detection projects). `performance.html`, `settings.html`, `video.html` are deprecated — their routes 301-redirect to `overview`.
- `data/projects.json` — the list of projects; the only real persisted app config now. `data/settings.json` is legacy, read once for migration and otherwise untouched.
- `models/` — local pre-trained/fine-tuned YOLO model weights, shared across all projects.

### Projects

A project record (`services/project_store.py`) has the same shape the old global `settings.json` did — `selected_dataset_folder`, `export_location`, `class_labels`, `image_size`, `export_format`, `confidence_threshold`, `selected_video_path`, `active_model_path` — plus `id`, `name`, `task_type`, `created_at`. The current project id travels in the URL, not in any server-side session state; `base.html` also drops it into `window.SCOPE_PROJECT_ID` for the page's TypeScript to read when building its own `/api/project/<id>/...` fetch calls (see `static/ts/base.ts`). `task_type` is one of `detection` / `segmentation` / `classification`; only `detection` has a real Annotate/Train pipeline — the other two render `task_type_stub.html` instead.

### Annotator rendering

The annotator (`static/ts/annotator.ts`) layers a hidden `<img id="image-layer">` (the pixel source, loaded from `/api/project/<project_id>/image_serve/`) under an absolutely-positioned `<canvas id="draw-canvas">` (vector overlay for boxes/handles/crosshair), both inside a `#zoom-wrapper` that gets CSS `transform: translate()/scale()` for pan/zoom. Canvas dimensions are set to the image's native resolution, so annotations are drawn and stored in native pixel space, not screen space. Zoom/pan and box drag/resize state are plain in-memory globals in the module — no state container.

### Training progress

Training status is HTTP-polled (`setInterval`, 2s) against `/api/project/<project_id>/train_status/`, which reads an in-memory dict in `yolo_training.py` updated via an Ultralytics `on_train_epoch_end` callback. There is no websocket/SSE. Only the final epoch's metrics row is parsed and shown; per-epoch history (`results.csv`) is written by Ultralytics but not currently read or charted.

## Workflow

Commit messages: short, imperative, present-tense summary lines (e.g. "Add video/train/performance tabs"); a `feat:`/`fix:`/`docs:` prefix shows up sometimes but isn't required. After editing anything in `static/ts/*.ts`, run `npm run build` before considering the change done — `static/js/*.js` is generated output and must never be hand-edited.

## Docs map

These aren't loaded automatically — only `CLAUDE.md` is. Open them when a task actually needs them, via the `/doc` skill or directly:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — deeper reference (per-service breakdown, full route table, training lifecycle) beyond the summary above.
- [docs/IDEAS.md](docs/IDEAS.md) — freeform scratchpad for the user's ideas.
- [docs/plans/](docs/plans/) — saved plans for non-trivial work, indexed in `docs/plans/README.md`.
- [CHANGELOG.md](CHANGELOG.md) — a simple dated log of notable changes.

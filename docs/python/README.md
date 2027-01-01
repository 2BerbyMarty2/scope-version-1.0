# Python Functions & Usage Documentation

Static AST call-graph inventory of all Python functions and methods across S.C.O.P.E.’s four Python packages (`vision`, `file_manager`, `dataset_export`, `computer_diagnostics`), tracing reachability from the Node server’s `python -m` entry points and the 25 preprocessing operations exposed in [`shared/src/preprocessSteps.ts`](../../shared/src/preprocessSteps.ts).

> **Scope:** Counts cover non-dunder functions and class methods (`__init__`, `__repr__`, etc. excluded). **App-used** means reachable from a Node server entry point or UI preprocessing op; **Library / Test-only** means tested or referenced by library-only code without an active app route; **Unused** means zero call sites in production code or tests.

## Package Index & Scorecard

| Package doc | Files | Functions & methods | App-used | Library / Test-only | Unused | App usage % |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [`vision/`](vision.md) | 19 | 158 | 113 | 40 | 5 | **71.5%** |
| [`file_manager/`](file-manager.md) | 15 | 86 | 79 | 7 | 0 | **91.9%** |
| [`dataset_export/`](dataset-export.md) | 4 | 53 | 53 | 0 | 0 | **100.0%** |
| [`computer_diagnostics/`](computer-diagnostics.md) | 13 | 75 | 72 | 3 | 0 | **96.0%** |
| **Total** | **51** | **372** | **317** | **50** | **5** | **85.2%** |

## Key Findings

- **Overall app utilization is 85.2% (317 of 372 functions/methods).**
- **[`dataset_export/`](dataset-export.md) is 100% used (53/53)** — every helper directly powers YOLO/COCO/VOC dataset export or named Output deliveries.
- **[`computer_diagnostics/`](computer-diagnostics.md) is 96.0% used (72/75)** — only `clear_cache`, `ComputerDiagnostics.save_json`, and `ImageDiagnostics.dataset_info` are library/test-only. *(Note: `--cameras` and `--private` CLI flags exist for standalone use, but `DiagnosticsRunner.ts` deliberately never passes them.)*
- **[`file_manager/`](file-manager.md) is 91.9% used (79/86)** — 7 general-purpose `FileManager` helpers (`read_text`, `read_json`, `folder_summary`, `create_folder`, `write_file`, `write_json`, `move`) are tested but not called by the Node server.
- **[`vision/`](vision.md) is 71.5% used (113/158)** — all worker/preview/batch/predict modules (`train_worker`, `project_predict`, `project_preview`, `project_batch`, `labels`) are **100% used**. The rest is classical CV library code (`detection/`, `visualization/`), 20 `_PIPELINE_OPERATIONS` not yet exposed in the Preprocess UI, and **5 genuinely unused private helpers**.

## Node Server → Python Entry Points (14 modules)

| Python module (`python -m ...`) | Invoked from (`server/src/`) | Role |
| --- | --- | --- |
| `computer_diagnostics` | [`DiagnosticsRunner.ts`](../../server/src/DiagnosticsRunner.ts) | Quick/slow hardware & runtime diagnostics, `--plan`, and YOLO11n speed test |
| `dataset_export` | [`DatasetExport.ts`](../../server/src/DatasetExport.ts), [`DeliveryExport.ts`](../../server/src/DeliveryExport.ts) | Dataset export (`check`, `export`) and named Output delivery (`delivery-preview`, `delivery-export`) |
| `file_manager.backup` | [`StorageService.ts`](../../server/src/StorageService.ts), [`backup.ts`](../../server/src/routes/backup.ts), [`workspace.ts`](../../server/src/routes/workspace.ts) | Native OS folder/file pickers for DB backup, workspace locate/restore/create |
| `file_manager.dataset_files` | [`DatasetImports.ts`](../../server/src/DatasetImports.ts) | Move removed managed datasets to OS Trash; safe file rename |
| `file_manager.dataset_import` | [`DatasetImports.ts`](../../server/src/DatasetImports.ts) | Pre-import local scan, staged copy + SHA-256 index, hardened Kaggle ZIP extraction |
| `file_manager.model_files` | [`ModelFiles.ts`](../../server/src/ModelFiles.ts) | Native `.pt` file picker and moving removed models to OS Trash |
| `file_manager.portable_archive` | [`StorageService.ts`](../../server/src/StorageService.ts) | Pack and SHA-256-verify `.scope-project.zip` portable archives |
| `file_manager.project_images` | [`ProjectImages.ts`](../../server/src/ProjectImages.ts) | Folder pickers, paged image listing, thumbnails, full images, inspect, reveal in Finder |
| `file_manager.run_files` | [`TrainingRuns.ts`](../../server/src/TrainingRuns.ts) | Move deleted training run folders to OS Trash |
| `file_manager.yolo_labels` | [`DatasetImports.ts`](../../server/src/DatasetImports.ts) | Validate and preview/apply inert `.txt` YOLO detection labels |
| `vision.project_batch` | [`BatchPreprocess.ts`](../../server/src/BatchPreprocess.ts) | Batch-preprocess an entire folder or materialize a derived managed dataset |
| `vision.project_predict` | [`ModelInference.ts`](../../server/src/ModelInference.ts) | Single-image local YOLO detection inference |
| `vision.project_preview` | [`ImagePreview.ts`](../../server/src/ImagePreview.ts) | Single-image live preprocessing preview + transformed box coordinates |
| `vision.train_worker` | [`TrainingRuns.ts`](../../server/src/TrainingRuns.ts) | Detached Ultralytics YOLO training worker with metrics, resume, and cancel |

## Dead Code & Unwired Library Surface

### Genuinely unused functions (5 — all in `vision/`)

| File | Function / Method | Notes |
| --- | --- | --- |
| [`vision/core/processor.py`](../../vision/core/processor.py#L558) | `ImageProcessor._mask_result` | Docstring notes it was kept for future operation modules. |
| [`vision/operations/color.py`](../../vision/operations/color.py#L10) | `ColorMixin._with_order` | One-line wrapper around `_like(..., color_order=...)`; never called. |
| [`vision/operations/color.py`](../../vision/operations/color.py#L157) | `ColorMixin._convert` | Wrapper around `cv2.cvtColor` + `_like`; `to_hsv`/`to_lab` call `cv2.cvtColor` directly. |
| [`vision/operations/color.py`](../../vision/operations/color.py#L276) | `ColorMixin._luminance_split` | Returns grayscale copy; never called. |
| [`vision/operations/edges.py`](../../vision/operations/edges.py#L13) | `_gradient_pair` | Sobel gx/gy helper in `edges.py`; never called. |

### Registered `vision` pipeline ops not exposed in the UI (20 of 45)

Registered in [`vision/pipeline/pipeline.py`](../../vision/pipeline/pipeline.py) (`_PIPELINE_OPERATIONS`) and unit-tested, but not in [`shared/src/preprocessSteps.ts`](../../shared/src/preprocessSteps.ts):

- `bgr`, `box_blur`, `candidate_boxes`, `color_mask`, `draw_boxes`, `fill_holes`, `hsv`, `lab`, `laplacian`, `morph_gradient`, `overlay`, `pad`, `prewitt`, `remove_small_objects`, `rgb`, `rotate90`, `scharr`, `stretch_contrast`, `watershed`, `watershed_mask`

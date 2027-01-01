# `dataset_export/` Functions & Usage

[← Back to Python Docs](README.md) · Source folder: [`dataset_export/`](../../dataset_export/)

Validated YOLO, COCO JSON, and Pascal VOC dataset exporter plus named Output folder/ZIP delivery planner and writer.

- **Functions & methods:** 53 non-dunder (53 app-used · 0 library/test-only · 0 unused · **100.0% app usage**)

## Per-file usage

| File | Total | App-used | Library / Test-only | Unused | Usage % |
| --- | ---: | ---: | ---: | ---: | ---: |
| [`dataset_export/__main__.py`](../../dataset_export/__main__.py) | 3 | 3 | 0 | 0 | 100% |
| [`dataset_export/dataset.py`](../../dataset_export/dataset.py) | 11 | 11 | 0 | 0 | 100% |
| [`dataset_export/delivery.py`](../../dataset_export/delivery.py) | 14 | 14 | 0 | 0 | 100% |
| [`dataset_export/formats.py`](../../dataset_export/formats.py) | 25 | 25 | 0 | 0 | 100% |

## All functions & methods

### [`dataset_export/__main__.py`](../../dataset_export/__main__.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `progress` | [L17](../../dataset_export/__main__.py#L17) | App-used |
| `_cancel` | [L29](../../dataset_export/__main__.py#L29) | App-used |
| `main` | [L41](../../dataset_export/__main__.py#L41) | Entrypoint |

### [`dataset_export/dataset.py`](../../dataset_export/dataset.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_silent` | [L27](../../dataset_export/dataset.py#L27) | App-used |
| `_folders` | [L31](../../dataset_export/dataset.py#L31) | App-used |
| `_state` | [L47](../../dataset_export/dataset.py#L47) | App-used |
| `check` | [L53](../../dataset_export/dataset.py#L53) | App-used |
| `_frame_key` | [L74](../../dataset_export/dataset.py#L74) | App-used |
| `assign` | [L81](../../dataset_export/dataset.py#L81) | App-used |
| `_picture` | [L128](../../dataset_export/dataset.py#L128) | App-used |
| `_verify` | [L154](../../dataset_export/dataset.py#L154) | App-used |
| `_ignore_cancelling` | [L175](../../dataset_export/dataset.py#L175) | App-used |
| `_publish` | [L186](../../dataset_export/dataset.py#L186) | App-used |
| `export` | [L201](../../dataset_export/dataset.py#L201) | App-used |

### [`dataset_export/delivery.py`](../../dataset_export/delivery.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_case_key` | [L39](../../dataset_export/delivery.py#L39) | App-used |
| `_sanitize_folder` | [L43](../../dataset_export/delivery.py#L43) | App-used |
| `_validate_folder_name` | [L50](../../dataset_export/delivery.py#L50) | App-used |
| `_validate_pattern` | [L67](../../dataset_export/delivery.py#L67) | App-used |
| `_validate_stem` | [L98](../../dataset_export/delivery.py#L98) | App-used |
| `_expand_pattern` | [L114](../../dataset_export/delivery.py#L114) | App-used |
| `_sort_key` | [L131](../../dataset_export/delivery.py#L131) | App-used |
| `_output_extension` | [L136](../../dataset_export/delivery.py#L136) | App-used |
| `_geometry_preview` | [L152](../../dataset_export/delivery.py#L152) | App-used |
| `_estimate_image_bytes` | [L182](../../dataset_export/delivery.py#L182) | App-used |
| `delivery_preview` | [L193](../../dataset_export/delivery.py#L193) | App-used |
| `_verify_delivery` | [L441](../../dataset_export/delivery.py#L441) | App-used |
| `_slug_folder` | [L490](../../dataset_export/delivery.py#L490) | App-used |
| `delivery_export` | [L494](../../dataset_export/delivery.py#L494) | App-used |

### [`dataset_export/formats.py`](../../dataset_export/formats.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `clip` | [L15](../../dataset_export/formats.py#L15) | App-used |
| `yolo_row` | [L20](../../dataset_export/formats.py#L20) | App-used |
| `_write` | [L26](../../dataset_export/formats.py#L26) | App-used |
| `_read` | [L31](../../dataset_export/formats.py#L31) | App-used |
| `_holds` | [L36](../../dataset_export/formats.py#L36) | App-used |
| `_bad_box` | [L43](../../dataset_export/formats.py#L43) | App-used |
| `_stem` | [L47](../../dataset_export/formats.py#L47) | App-used |
| `Writer.path` | [L58](../../dataset_export/formats.py#L58) | App-used |
| `Yolo.folders` | [L63](../../dataset_export/formats.py#L63) | App-used |
| `Yolo.image_folder` | [L66](../../dataset_export/formats.py#L66) | App-used |
| `Yolo.add` | [L69](../../dataset_export/formats.py#L69) | App-used |
| `Yolo.finish` | [L74](../../dataset_export/formats.py#L74) | App-used |
| `Yolo.verify` | [L81](../../dataset_export/formats.py#L81) | App-used |
| `Coco.folders` | [L107](../../dataset_export/formats.py#L107) | App-used |
| `Coco.image_folder` | [L110](../../dataset_export/formats.py#L110) | App-used |
| `Coco.add` | [L113](../../dataset_export/formats.py#L113) | App-used |
| `Coco.finish` | [L129](../../dataset_export/formats.py#L129) | App-used |
| `Coco.verify` | [L133](../../dataset_export/formats.py#L133) | App-used |
| `Voc.problem` | [L186](../../dataset_export/formats.py#L186) | App-used |
| `Voc.folders` | [L191](../../dataset_export/formats.py#L191) | App-used |
| `Voc.image_folder` | [L194](../../dataset_export/formats.py#L194) | App-used |
| `Voc.add` | [L197](../../dataset_export/formats.py#L197) | App-used |
| `Voc.finish` | [L232](../../dataset_export/formats.py#L232) | App-used |
| `Voc.verify` | [L236](../../dataset_export/formats.py#L236) | App-used |
| `_depth` | [L263](../../dataset_export/formats.py#L263) | App-used |

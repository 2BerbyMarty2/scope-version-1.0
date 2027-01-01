# `vision/` Functions & Usage

[← Back to Python Docs](README.md) · Source folder: [`vision/`](../../vision/)

Image preprocessing pipeline, label coordinate tracking, local YOLO inference, batch processing, and detached Ultralytics training worker.

- **Functions & methods:** 158 non-dunder (113 app-used · 40 library/test-only · 5 unused · **71.5% app usage**)

## Per-file usage

| File | Total | App-used | Library / Test-only | Unused | Usage % |
| --- | ---: | ---: | ---: | ---: | ---: |
| [`vision/labels.py`](../../vision/labels.py) | 11 | 11 | 0 | 0 | 100% |
| [`vision/project_batch.py`](../../vision/project_batch.py) | 11 | 11 | 0 | 0 | 100% |
| [`vision/project_predict.py`](../../vision/project_predict.py) | 11 | 11 | 0 | 0 | 100% |
| [`vision/project_preview.py`](../../vision/project_preview.py) | 4 | 4 | 0 | 0 | 100% |
| [`vision/train_worker.py`](../../vision/train_worker.py) | 23 | 23 | 0 | 0 | 100% |
| [`vision/visualization/drawing.py`](../../vision/visualization/drawing.py) | 4 | 0 | 4 | 0 | 0% |
| [`vision/pipeline/pipeline.py`](../../vision/pipeline/pipeline.py) | 4 | 4 | 0 | 0 | 100% |
| [`vision/core/processor.py`](../../vision/core/processor.py) | 19 | 14 | 4 | 1 | 74% |
| [`vision/core/types.py`](../../vision/core/types.py) | 9 | 4 | 5 | 0 | 44% |
| [`vision/operations/color.py`](../../vision/operations/color.py) | 10 | 3 | 4 | 3 | 30% |
| [`vision/operations/edges.py`](../../vision/operations/edges.py) | 8 | 3 | 4 | 1 | 38% |
| [`vision/operations/enhancement.py`](../../vision/operations/enhancement.py) | 6 | 5 | 1 | 0 | 83% |
| [`vision/operations/filters.py`](../../vision/operations/filters.py) | 5 | 4 | 1 | 0 | 80% |
| [`vision/operations/geometry.py`](../../vision/operations/geometry.py) | 11 | 8 | 3 | 0 | 73% |
| [`vision/operations/morphology.py`](../../vision/operations/morphology.py) | 7 | 5 | 2 | 0 | 71% |
| [`vision/operations/threshold.py`](../../vision/operations/threshold.py) | 4 | 3 | 1 | 0 | 75% |
| [`vision/detection/candidates.py`](../../vision/detection/candidates.py) | 3 | 0 | 3 | 0 | 0% |
| [`vision/detection/components.py`](../../vision/detection/components.py) | 6 | 0 | 6 | 0 | 0% |
| [`vision/detection/watershed.py`](../../vision/detection/watershed.py) | 2 | 0 | 2 | 0 | 0% |

## All functions & methods

### [`vision/labels.py`](../../vision/labels.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `LabelTracker.follow` | [L22](../../vision/labels.py#L22) | App-used |
| `LabelTracker.boxes` | [L36](../../vision/labels.py#L36) | App-used |
| `step_matrix` | [L55](../../vision/labels.py#L55) | App-used |
| `_resize` | [L69](../../vision/labels.py#L69) | App-used |
| `_letterbox` | [L73](../../vision/labels.py#L73) | App-used |
| `_crop` | [L78](../../vision/labels.py#L78) | App-used |
| `_pad` | [L82](../../vision/labels.py#L82) | App-used |
| `_rotate90` | [L86](../../vision/labels.py#L86) | App-used |
| `_rotate` | [L95](../../vision/labels.py#L95) | App-used |
| `_clip` | [L114](../../vision/labels.py#L114) | App-used |
| `_area` | [L131](../../vision/labels.py#L131) | App-used |

### [`vision/project_batch.py`](../../vision/project_batch.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_silent` | [L34](../../vision/project_batch.py#L34) | App-used |
| `_key` | [L38](../../vision/project_batch.py#L38) | App-used |
| `_shortened` | [L43](../../vision/project_batch.py#L43) | App-used |
| `output_names` | [L47](../../vision/project_batch.py#L47) | App-used |
| `_checked` | [L64](../../vision/project_batch.py#L64) | App-used |
| `_process` | [L72](../../vision/project_batch.py#L72) | App-used |
| `_verify` | [L83](../../vision/project_batch.py#L83) | App-used |
| `batch` | [L101](../../vision/project_batch.py#L101) | App-used |
| `progress` | [L167](../../vision/project_batch.py#L167) | App-used |
| `_stop_cleanly` | [L179](../../vision/project_batch.py#L179) | App-used |
| `main` | [L195](../../vision/project_batch.py#L195) | Entrypoint |

### [`vision/project_predict.py`](../../vision/project_predict.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `to_boxes` | [L30](../../vision/project_predict.py#L30) | App-used |
| `_span` | [L54](../../vision/project_predict.py#L54) | App-used |
| `_stdout_to_stderr` | [L65](../../vision/project_predict.py#L65) | App-used |
| `_weights_revision` | [L79](../../vision/project_predict.py#L79) | App-used |
| `_import_yolo` | [L87](../../vision/project_predict.py#L87) | App-used |
| `_load` | [L100](../../vision/project_predict.py#L100) | App-used |
| `_infer` | [L112](../../vision/project_predict.py#L112) | App-used |
| `_to_rgb` | [L131](../../vision/project_predict.py#L131) | App-used |
| `_run` | [L138](../../vision/project_predict.py#L138) | App-used |
| `predict` | [L169](../../vision/project_predict.py#L169) | App-used |
| `main` | [L187](../../vision/project_predict.py#L187) | Entrypoint |

### [`vision/project_preview.py`](../../vision/project_preview.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `display_source` | [L29](../../vision/project_preview.py#L29) | App-used |
| `run_steps` | [L54](../../vision/project_preview.py#L54) | App-used |
| `preview` | [L84](../../vision/project_preview.py#L84) | App-used |
| `main` | [L104](../../vision/project_preview.py#L104) | Entrypoint |

### [`vision/train_worker.py`](../../vision/train_worker.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_now` | [L43](../../vision/train_worker.py#L43) | App-used |
| `Status._keep_earlier` | [L64](../../vision/train_worker.py#L64) | App-used |
| `Status.write` | [L75](../../vision/train_worker.py#L75) | App-used |
| `Status.add_epoch` | [L84](../../vision/train_worker.py#L84) | App-used |
| `Status.start_heartbeat` | [L89](../../vision/train_worker.py#L89) | App-used |
| `Status.finish` | [L100](../../vision/train_worker.py#L100) | App-used |
| `_number` | [L108](../../vision/train_worker.py#L108) | App-used |
| `epoch_metrics` | [L117](../../vision/train_worker.py#L117) | App-used |
| `pick_device` | [L122](../../vision/train_worker.py#L122) | App-used |
| `read_config` | [L137](../../vision/train_worker.py#L137) | App-used |
| `_plain_name` | [L152](../../vision/train_worker.py#L152) | App-used |
| `read_manifest` | [L156](../../vision/train_worker.py#L156) | App-used |
| `_label_name` | [L181](../../vision/train_worker.py#L181) | App-used |
| `copy_dataset` | [L185](../../vision/train_worker.py#L185) | App-used |
| `_count_boxes` | [L229](../../vision/train_worker.py#L229) | App-used |
| `block_network` | [L241](../../vision/train_worker.py#L241) | App-used |
| `_import_libraries` | [L260](../../vision/train_worker.py#L260) | App-used |
| `_train` | [L292](../../vision/train_worker.py#L292) | App-used |
| `_add_callbacks` | [L366](../../vision/train_worker.py#L366) | App-used |
| `_best_weights` | [L399](../../vision/train_worker.py#L399) | App-used |
| `_explain` | [L408](../../vision/train_worker.py#L408) | App-used |
| `run` | [L420](../../vision/train_worker.py#L420) | App-used |
| `main` | [L463](../../vision/train_worker.py#L463) | Entrypoint |

### [`vision/visualization/drawing.py`](../../vision/visualization/drawing.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `DrawingMixin.draw_boxes` | [L14](../../vision/visualization/drawing.py#L14) | Library / Test-only |
| `DrawingMixin.overlay` | [L99](../../vision/visualization/drawing.py#L99) | Library / Test-only |
| `DrawingMixin.draw_points` | [L142](../../vision/visualization/drawing.py#L142) | Library / Test-only |
| `DrawingMixin.draw_contours` | [L168](../../vision/visualization/drawing.py#L168) | Library / Test-only |

### [`vision/pipeline/pipeline.py`](../../vision/pipeline/pipeline.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `PipelineMixin.available_operations` | [L67](../../vision/pipeline/pipeline.py#L67) | App-used |
| `PipelineMixin.apply` | [L74](../../vision/pipeline/pipeline.py#L74) | App-used |
| `PipelineMixin._parse_step` | [L119](../../vision/pipeline/pipeline.py#L119) | App-used |
| `PipelineMixin.apply_pipeline` | [L164](../../vision/pipeline/pipeline.py#L164) | App-used |

### [`vision/core/processor.py`](../../vision/core/processor.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `ImageProcessor._init` | [L57](../../vision/core/processor.py#L57) | App-used |
| `ImageProcessor._wrap` | [L124](../../vision/core/processor.py#L124) | App-used |
| `ImageProcessor._like` | [L144](../../vision/core/processor.py#L144) | App-used |
| `ImageProcessor.from_file` | [L162](../../vision/core/processor.py#L162) | Library / Test-only |
| `ImageProcessor.save` | [L227](../../vision/core/processor.py#L227) | App-used |
| `ImageProcessor.shape` | [L317](../../vision/core/processor.py#L317) | App-used |
| `ImageProcessor.height` | [L323](../../vision/core/processor.py#L323) | App-used |
| `ImageProcessor.width` | [L329](../../vision/core/processor.py#L329) | App-used |
| `ImageProcessor.channels` | [L335](../../vision/core/processor.py#L335) | App-used |
| `ImageProcessor.is_gray` | [L344](../../vision/core/processor.py#L344) | App-used |
| `ImageProcessor.color_order` | [L354](../../vision/core/processor.py#L354) | App-used |
| `ImageProcessor.float32` | [L360](../../vision/core/processor.py#L360) | App-used |
| `ImageProcessor.uint8` | [L369](../../vision/core/processor.py#L369) | App-used |
| `ImageProcessor.array` | [L408](../../vision/core/processor.py#L408) | App-used |
| `ImageProcessor.copy` | [L440](../../vision/core/processor.py#L440) | App-used |
| `ImageProcessor.statistics` | [L465](../../vision/core/processor.py#L465) | Library / Test-only |
| `ImageProcessor.histogram` | [L487](../../vision/core/processor.py#L487) | Library / Test-only |
| `ImageProcessor._validate_same_size` | [L540](../../vision/core/processor.py#L540) | Library / Test-only |
| `ImageProcessor._mask_result` | [L558](../../vision/core/processor.py#L558) | Unused |

### [`vision/core/types.py`](../../vision/core/types.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `Box.width` | [L20](../../vision/core/types.py#L20) | App-used |
| `Box.height` | [L24](../../vision/core/types.py#L24) | App-used |
| `Box.center` | [L28](../../vision/core/types.py#L28) | App-used |
| `Box.xyxy` | [L35](../../vision/core/types.py#L35) | App-used |
| `Box.xywh` | [L39](../../vision/core/types.py#L39) | Library / Test-only |
| `Box.to_yolo` | [L47](../../vision/core/types.py#L47) | Library / Test-only |
| `Box.iou` | [L63](../../vision/core/types.py#L63) | Library / Test-only |
| `Letterbox.to_original` | [L107](../../vision/core/types.py#L107) | Library / Test-only |
| `Letterbox.to_canvas` | [L119](../../vision/core/types.py#L119) | Library / Test-only |

### [`vision/operations/color.py`](../../vision/operations/color.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `ColorMixin._with_order` | [L10](../../vision/operations/color.py#L10) | Unused |
| `ColorMixin.to_grayscale` | [L13](../../vision/operations/color.py#L13) | UI op |
| `ColorMixin.to_rgb` | [L61](../../vision/operations/color.py#L61) | App-used |
| `ColorMixin.to_bgr` | [L109](../../vision/operations/color.py#L109) | App-used |
| `ColorMixin._convert` | [L157](../../vision/operations/color.py#L157) | Unused |
| `ColorMixin.to_hsv` | [L168](../../vision/operations/color.py#L168) | Library / Test-only |
| `ColorMixin.to_lab` | [L190](../../vision/operations/color.py#L190) | Library / Test-only |
| `ColorMixin.color_mask` | [L212](../../vision/operations/color.py#L212) | Library / Test-only |
| `ColorMixin.split_channels` | [L259](../../vision/operations/color.py#L259) | Library / Test-only |
| `ColorMixin._luminance_split` | [L276](../../vision/operations/color.py#L276) | Unused |

### [`vision/operations/edges.py`](../../vision/operations/edges.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_gradient_pair` | [L13](../../vision/operations/edges.py#L13) | Unused |
| `EdgeMixin.gradients` | [L45](../../vision/operations/edges.py#L45) | Library / Test-only |
| `EdgeMixin._edge_map` | [L96](../../vision/operations/edges.py#L96) | App-used |
| `EdgeMixin.sobel` | [L134](../../vision/operations/edges.py#L134) | UI op |
| `EdgeMixin.scharr` | [L149](../../vision/operations/edges.py#L149) | Library / Test-only |
| `EdgeMixin.prewitt` | [L185](../../vision/operations/edges.py#L185) | Library / Test-only |
| `EdgeMixin.laplacian` | [L238](../../vision/operations/edges.py#L238) | Library / Test-only |
| `EdgeMixin.canny` | [L275](../../vision/operations/edges.py#L275) | UI op |

### [`vision/operations/enhancement.py`](../../vision/operations/enhancement.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `EnhancementMixin.invert` | [L10](../../vision/operations/enhancement.py#L10) | UI op |
| `EnhancementMixin.brightness_contrast` | [L35](../../vision/operations/enhancement.py#L35) | UI op |
| `EnhancementMixin.gamma` | [L73](../../vision/operations/enhancement.py#L73) | UI op |
| `EnhancementMixin.stretch_contrast` | [L143](../../vision/operations/enhancement.py#L143) | Library / Test-only |
| `EnhancementMixin.equalize_histogram` | [L200](../../vision/operations/enhancement.py#L200) | UI op |
| `EnhancementMixin.clahe` | [L217](../../vision/operations/enhancement.py#L217) | UI op |

### [`vision/operations/filters.py`](../../vision/operations/filters.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `FilterMixin.box_blur` | [L10](../../vision/operations/filters.py#L10) | Library / Test-only |
| `FilterMixin.gaussian_blur` | [L30](../../vision/operations/filters.py#L30) | UI op |
| `FilterMixin.median_blur` | [L56](../../vision/operations/filters.py#L56) | UI op |
| `FilterMixin.bilateral_filter` | [L72](../../vision/operations/filters.py#L72) | UI op |
| `FilterMixin.sharpen` | [L87](../../vision/operations/filters.py#L87) | UI op |

### [`vision/operations/geometry.py`](../../vision/operations/geometry.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `GeometryMixin.resize` | [L12](../../vision/operations/geometry.py#L12) | UI op |
| `GeometryMixin.letterbox_layout` | [L32](../../vision/operations/geometry.py#L32) | App-used |
| `GeometryMixin.letterbox` | [L70](../../vision/operations/geometry.py#L70) | UI op |
| `GeometryMixin.crop` | [L135](../../vision/operations/geometry.py#L135) | UI op |
| `GeometryMixin.pad` | [L182](../../vision/operations/geometry.py#L182) | Library / Test-only |
| `GeometryMixin.flip_horizontal` | [L227](../../vision/operations/geometry.py#L227) | UI op |
| `GeometryMixin.flip_vertical` | [L235](../../vision/operations/geometry.py#L235) | UI op |
| `GeometryMixin.rotate90` | [L243](../../vision/operations/geometry.py#L243) | Library / Test-only |
| `GeometryMixin.rotation_layout` | [L259](../../vision/operations/geometry.py#L259) | App-used |
| `GeometryMixin.rotate` | [L322](../../vision/operations/geometry.py#L322) | UI op |
| `GeometryMixin.to_model_input` | [L351](../../vision/operations/geometry.py#L351) | Library / Test-only |

### [`vision/operations/morphology.py`](../../vision/operations/morphology.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `_structuring_element` | [L14](../../vision/operations/morphology.py#L14) | App-used |
| `MorphologyMixin.erode` | [L52](../../vision/operations/morphology.py#L52) | UI op |
| `MorphologyMixin.dilate` | [L72](../../vision/operations/morphology.py#L72) | UI op |
| `MorphologyMixin.opening` | [L92](../../vision/operations/morphology.py#L92) | UI op |
| `MorphologyMixin.closing` | [L113](../../vision/operations/morphology.py#L113) | UI op |
| `MorphologyMixin.morph_gradient` | [L134](../../vision/operations/morphology.py#L134) | Library / Test-only |
| `MorphologyMixin.fill_holes` | [L153](../../vision/operations/morphology.py#L153) | Library / Test-only |

### [`vision/operations/threshold.py`](../../vision/operations/threshold.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `ThresholdMixin.threshold` | [L10](../../vision/operations/threshold.py#L10) | UI op |
| `ThresholdMixin.otsu_value` | [L31](../../vision/operations/threshold.py#L31) | Library / Test-only |
| `ThresholdMixin.otsu` | [L43](../../vision/operations/threshold.py#L43) | UI op |
| `ThresholdMixin.adaptive_threshold` | [L69](../../vision/operations/threshold.py#L69) | UI op |

### [`vision/detection/candidates.py`](../../vision/detection/candidates.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `CandidateMixin.candidate_boxes` | [L12](../../vision/detection/candidates.py#L12) | Library / Test-only |
| `CandidateMixin.filter_boxes` | [L105](../../vision/detection/candidates.py#L105) | Library / Test-only |
| `CandidateMixin.non_max_suppression` | [L140](../../vision/detection/candidates.py#L140) | Library / Test-only |

### [`vision/detection/components.py`](../../vision/detection/components.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `label_components` | [L9](../../vision/detection/components.py#L9) | Library / Test-only |
| `component_boxes` | [L42](../../vision/detection/components.py#L42) | Library / Test-only |
| `ComponentsMixin._as_mask` | [L98](../../vision/detection/components.py#L98) | Library / Test-only |
| `ComponentsMixin.connected_components` | [L112](../../vision/detection/components.py#L112) | Library / Test-only |
| `ComponentsMixin.bounding_boxes` | [L126](../../vision/detection/components.py#L126) | Library / Test-only |
| `ComponentsMixin.remove_small_objects` | [L142](../../vision/detection/components.py#L142) | Library / Test-only |

### [`vision/detection/watershed.py`](../../vision/detection/watershed.py)

| Function / Method | Line | Status |
| --- | ---: | --- |
| `WatershedMixin.watershed` | [L10](../../vision/detection/watershed.py#L10) | Library / Test-only |
| `WatershedMixin.watershed_mask` | [L102](../../vision/detection/watershed.py#L102) | Library / Test-only |

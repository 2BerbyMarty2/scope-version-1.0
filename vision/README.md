# vision

Image processing for S.C.O.P.E., in Python: the steps that get pictures ready for object detection. The app's Preprocess panel runs it on an open project image through `project_preview.py` (`python -m vision.project_preview`, run by `server/src/ImagePreview.ts`), which only reads the image, moves its boxes along and names the step that fails. That command also needs Pillow and `file_manager`. Other Python work lives in its own folder at the repo root, such as `computer_diagnostics/`.

It needs numpy and **OpenCV** (`opencv-python`), which does the work.

## `ImageProcessor`

One class, built from mixins that live in their own folders. Users only ever touch `ImageProcessor`.

| Folder | Holds |
|---|---|
| `core/` | `ImageProcessor` itself (the pixels, file reading and saving, `uint8` / `float32` views, statistics) and `Box`, `Gradients`, `Letterbox` |
| `labels.py` | `LabelTracker` moves labelled boxes through pipeline steps, cuts them at the edge and drops those with less than a pixel left. A new step that changes the size or moves pixels needs an entry in its `_MOVES` |
| `operations/` | `color.py`, `enhancement.py`, `filters.py`, `edges.py`, `threshold.py`, `morphology.py`, `geometry.py` |
| `detection/` | `components.py` (connected components, boxes, `remove_small_objects`), `candidates.py` (`candidate_boxes`, `filter_boxes`, `non_max_suppression`), `watershed.py` |
| `visualization/` | `drawing.py` (`draw_boxes`, `overlay`, `draw_points`, `draw_contours`) |
| `pipeline/` | `pipeline.py` (`apply`, `apply_pipeline`, `available_operations`) |

**A method exists in one mixin only.** `test_no_method_is_defined_in_two_mixins` fails if a second copy appears, because the one earlier in the class list would silently win.

```python
from vision import ImageProcessor

image = ImageProcessor(array)            # BGR by default, like OpenCV: ImageProcessor(array, color_order="RGB")

edges = image.to_grayscale().gaussian_blur(5).canny(100, 200)   # a mask of thin outlines
edges.array                                                    # back to a numpy array

boxes = image.candidate_boxes(min_area=200)                    # boxes around what stands out (Otsu + components), no model
boxes[0].xyxy, boxes[0].to_yolo(image.width, image.height)     # (x1, y1, x2, y2) and the YOLO label format

image.draw_boxes(boxes).save("boxes.png")                      # see what it found

small, letterbox = image.letterbox((640, 640))                 # keeps the shape, and says where things went
x, y = letterbox.to_original(320, 320)                         # map a point back onto the original picture
x = image.to_model_input(size=640)                             # (3, 640, 640) float32, RGB, 0..1
```

Every method returns a **new** `ImageProcessor` of the same class; the one you called it on never changes. The ones that answer a question (`bounding_boxes`, `candidate_boxes`, `gradients`, `histogram`, `otsu_value`, `statistics`, …) return the answer instead.

### What is in it

| | |
|---|---|
| **Colour** | `to_grayscale`, `to_rgb`, `to_bgr`, `to_hsv`, `to_lab`, `color_mask` (a colour range, in HSV, LAB, RGB or BGR), `split_channels` |
| **Brightness and contrast** | `invert`, `brightness_contrast`, `gamma`, `stretch_contrast`, `equalize_histogram`, `clahe` |
| **Smoothing** | `box_blur`, `gaussian_blur`, `median_blur`, `bilateral_filter`, `sharpen` |
| **Edges** | `sobel`, `scharr`, `prewitt`, `laplacian`, `canny`, `gradients` (raw gx, gy, magnitude, angle) |
| **Masks** | `threshold`, `otsu`, `adaptive_threshold`, `erode`, `dilate`, `opening`, `closing`, `morph_gradient`, `fill_holes`, `remove_small_objects` |
| **Objects** | `connected_components`, `bounding_boxes`, `candidate_boxes`, `filter_boxes`, `non_max_suppression`, `watershed`, `watershed_mask` |
| **Geometry** | `resize`, `letterbox`, `crop`, `pad`, `flip_horizontal`, `flip_vertical`, `rotate90`, `rotate` |
| **For a detector** | `to_model_input`, `Box.to_yolo`, `Box.iou`, `Letterbox.to_original` / `to_canvas` |
| **Seeing it** | `draw_boxes`, `overlay`, `draw_points`, `draw_contours`, `save`, `from_file`, `histogram`, `statistics` |

### Conventions

* **Pixels keep their own type** (`uint8` unless you give something else) and their order, which is **BGR** by default. `color_order` is one of `BGR`, `RGB`, `BGRA`, `RGBA`, `HSV`, `LAB` (grey is worked out from the shape). Four channels mean alpha, so `BGR` with four channels becomes `BGRA`; a channel count that doesn't fit the order is an error.
* A **boolean** array becomes a `uint8` mask of 0 / 255 (OpenCV has no boolean images), and an `(H, W, 1)` array becomes `(H, W)`.
* Settings are **OpenCV's**, in pixel values: thresholds are 0..255, HSV hue is 0..179 (saturation and value 0..255), Canny thresholds are 0..255-scale gradient values, kernel sizes are odd whole numbers.
* `.array` is the array itself, not a copy, and by default `ImageProcessor(array)` uses the array you pass (`copy=True` to own a copy), so changing one in place changes the other. `.uint8` and `.float32` give a specific type: a 16-bit image is scaled to 0..255, a float image in 0..1 is scaled up, any other float is clipped to 0..255.
* Masks and edge maps are grey `uint8` with 0 and 255. `_as_mask` counts any pixel that isn't 0 as part of the object, so give the mask-based methods a thresholded picture (`image.otsu().bounding_boxes()`).
* A `Box` is `x1, y1, x2, y2` with `x2` and `y2` **exclusive**, so `image[y1:y2, x1:x2]` is the region. `draw_boxes` keeps a 1-pixel outline inside it.
* `label_components` gives OpenCV's four results `(count, labels, stats, centroids)`; the count includes the background as label 0. `watershed` gives labels where `1` is background, `2` and up are the objects and `-1` is the line where objects meet.
* Files are read and written with OpenCV. `from_file` gives `BGR` (or `BGRA` with transparency), or `RGB` / `RGBA` when asked for. `save` writes whatever the order is with the right colours; a float image is scaled to 8 bits first.
* `to_model_input` stretches the picture to `size` (it does not letterbox and returns no `Letterbox`). Use `letterbox()` first when the shape matters and you need to map boxes back.

### Pipelines as data

`apply(name, ...)` runs one named operation and `apply_pipeline([...])` runs several, so a pipeline can be sent in from the Node side as JSON:

```python
image.apply_pipeline([
    "grayscale",
    ["gaussian_blur", {"ksize": 5}],                # a JSON list works as well as a tuple
    {"op": "canny", "threshold1": 50, "threshold2": 120},
    ["crop", [0, 0, 200, 200], {}],                 # [name, positional arguments, keyword arguments]
])
ImageProcessor.available_operations()               # every name a step can use
```

An operation that returns something other than an image (`candidate_boxes` returns boxes) can only be the last step, and what it returns is handed back as it is.

## Trying a model on an image

`python -m vision.project_predict ROOT NAME FINGERPRINT MODEL_ID WEIGHTS_PATH`, run from the repository root, runs a YOLO **detection** model on one project image and prints one JSON line: `{"status": "ok", "value": …}` (the shape of `predictionSchema` in `client/src/data/predictionSchema.ts`) or `{"status": "missing" | "denied" | "conflict" | "error", "message": …}`. The image is read as `project_preview.py` reads it and is never written.

`WEIGHTS_PATH` is an absolute `.pt` path the server has already checked: loading a `.pt` file can run code. Nothing is downloaded or installed (`YOLO_OFFLINE`, `YOLO_AUTOINSTALL=false`), and library output goes to stderr. It uses Apple's GPU, else CUDA, else the processor, and retries on the processor if the graphics card fails. Boxes above 0.05 confidence (at most 300) are fractions of the upright image, highest first; `ms` is Ultralytics' preprocess, inference and postprocess time, without loading. It needs PyTorch, Ultralytics and Pillow.

## Training a model

`python -m vision.train_worker RUN_DIR`, run from the repository root as its own process, trains a YOLO **detection** model on an exported dataset. It reads `RUN_DIR/config.json` (`dataset`, `weights`, `epochs`, `imageSize`, `batch`, `device` of `auto` / `cpu` / `gpu`, `seed`; the weights must already be checked, as above) and keeps `RUN_DIR/status.json` up to date (`workerStatusSchema` in `client/src/data/trainingSchema.ts`), refreshing `updatedAt` about every 5 s. It exits with 1 when the run failed.

* The files listed in the export's `manifest.json` are copied to `RUN_DIR/dataset` and checked, and training uses that copy, so the export is only read. The copy is deleted when the run ends; `RUN_DIR/manifest.json` stays.
* Creating `RUN_DIR/cancel`, or SIGTERM, stops the run at the next batch and keeps the checkpoints saved so far. Weights are in `RUN_DIR/train/weights/`.
* `gpu` means CUDA or Apple's GPU and fails without one; an explicit choice is never switched.
* Nothing is downloaded or reported: internet sockets are refused, Ultralytics gets its own settings inside the run with every logger off, and mixed precision (its check downloads a model), plots and data-loader workers are off.
* A killed process (SIGKILL, power loss) cannot clean up: `status.json` keeps saying `running` and the dataset copy stays.

## Tests

From the repository root, with the project's `.venv`:

```bash
.venv/bin/python -m unittest discover -s vision/tests -t .
```

`tests/test_vision.py` covers this package, `tests/test_predict.py` the model run and `tests/test_train_worker.py` the training worker (their real runs are skipped without Ultralytics). The `…_matches_opencv` tests check that the wrapper gives what `cv2` gives.

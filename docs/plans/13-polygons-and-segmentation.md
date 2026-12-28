# 13 · Polygon annotations and segmentation workflow

Drafted 2026-12-28. Implements the polygon and segmentation extension noted in [02 · Annotation](02-annotation.md), [05 · Datasets](05-datasets.md) and [06 · Training](06-training.md).

## Goal

- Draw, edit and autosave polygon annotations alongside bounding boxes on the same project images.
- Transform polygons accurately through geometry preprocessing steps (resize, letterbox, flip, crop, rotate).
- Export YOLO segmentation datasets (`yolo-segment`), preview YOLO11-seg model suggestions, and train YOLO11-seg models.

## Storage and contract changes

- **Database:** bump `SCHEMA_VERSION` (add a `polygons_json` column on image annotations, defaulting to `'[]'`, or store polygons in a sibling column so every existing box-only row migrates cleanly with zero risk to existing labels). Extend the migration test and rely on the automatic pre-migration backup.
- **Shared schema** ([annotationSchema.ts](../../shared/src/annotationSchema.ts)):
  - Add `polygonSchema`: `{ id, classId, points: z.array(z.object({ x: fraction, y: fraction })).min(3).max(500) }`.
  - Validate finite coordinates in `[0, 1]`, at least 3 distinct vertices, and positive polygon area (shoelace formula).
  - Add `polygons: z.array(polygonSchema).max(2000).default([])` to `annotationSave` and `ImageAnnotations`.
- **Vision geometry** ([vision/labels.py](../../vision/labels.py)):
  - Extend `LabelTracker` to accept and transform polygons alongside boxes.
  - Implement exact polygon transforms for resize, letterbox, flip, rotate (project every vertex, unlike boxes which grow into axis-aligned envelopes) and crop (Sutherland–Hodgman clipping against the crop rectangle). Report cut and dropped polygons just like boxes.

## 13.1 · Storage, schema and geometry tracking

- [ ] Extend [annotationSchema.ts](../../shared/src/annotationSchema.ts) with `polygons` (defaulting to `[]` so older payloads and box-only tests stay valid).
- [ ] Add SQLite migration in [ProjectRepository.ts](../../server/src/ProjectRepository.ts) to persist `polygons` per image, include polygon counts in [ProjectSummary.ts](../../server/src/ProjectSummary.ts) and [DatasetExport.ts](../../server/src/DatasetExport.ts), and keep detached-label reconnection working for both boxes and polygons.
- [ ] Extend [vision/labels.py](../../vision/labels.py) and [vision/project_preview.py](../../vision/project_preview.py) to track polygons through every geometry step, and add unit tests in `vision/tests/` covering crop clipping, rotation, flip, letterbox and fully cropped-out polygons.
- [ ] Render read-only transformed polygons in [LabelOverlay.tsx](../../client/src/components/preprocess/LabelOverlay.tsx).

## 13.2 · Polygon editor and generalized history

- [ ] Add a tool toggle in [AnnotationCanvas.tsx](../../client/src/components/annotate/AnnotationCanvas.tsx) (Box `B` / Polygon `P` / Select `V`) using an SVG overlay inside [ZoomViewport.tsx](../../client/src/components/annotate/ZoomViewport.tsx) so polygons scale crisply at any zoom level.
- [ ] Support polygon creation: click to place vertices, click first vertex / double-click / Enter to close (minimum 3 points), Backspace to remove the last vertex, Escape to cancel.
- [ ] Support polygon editing: drag vertices, click an edge midpoint to insert a vertex, right-click or Delete on a selected vertex to remove it (down to 3), drag the whole polygon, and reassign class or delete the shape.
- [ ] Generalize [boxHistory.ts](../../client/src/components/annotate/boxHistory.ts) to snapshot boxes + polygons (and optionally class adds/renames for the current image session, closing the undo note in [KNOWN_ISSUES.md](../KNOWN_ISSUES.md)).
- [ ] Update [AnnotationList.tsx](../../client/src/components/annotate/AnnotationList.tsx) and empty-review detection so removing the last shape (box or polygon) still prompts "Mark as reviewed (empty)".

## 13.3 · YOLO-Seg export, inference and training

- [ ] Add `yolo-segment` format to [dataset_export/dataset.py](../../dataset_export/dataset.py) (requires [12.2](12-background-exports-and-formats.md) format dispatcher or plugs into it): write `class x1 y1 x2 y2 ...` normalized lines; offer an explicit option to convert boxes to 4-point polygons or skip box-only labels when an image mixes both, and report counts in the export summary.
- [ ] Update [project_predict.py](../../vision/project_predict.py) and [predictionSchema.ts](../../shared/src/predictionSchema.ts) so segmentation models return polygon contours (simplified with Douglas–Peucker to keep vertex counts editable) alongside bounding boxes, and let [SuggestionPanel.tsx](../../client/src/components/suggest/SuggestionPanel.tsx) accept them as polygons.
- [ ] Update [train_worker.py](../../vision/train_worker.py) and [trainingSchema.ts](../../shared/src/trainingSchema.ts) to train `yolo11*-seg` models on `yolo-segment` datasets and record mask metrics (`maskMap50`, `maskMap5095`) alongside box metrics.
- [ ] Once verified, add checksummed download blocks and flip `support.status` to `supported` in `model-info/yolo11*-seg.json` (coordinated with [14.4](14-batch-inference-video-and-models.md)).

## Acceptance

1. Draw a 5-vertex polygon and a box on the same image, reload the app, and confirm both restore within one pixel at 100% and 300% zoom.
2. Crop halfway through a polygon in Preprocess; confirm the preview clips cleanly to the crop boundary and reports 1 cut polygon without altering saved labels.
3. Undo and redo vertex edits, polygon deletion and box moves on the same image.
4. Export as `yolo-segment`, inspect the generated `.txt` row and `manifest.json`, and run a 1-epoch smoke test with `yolo11n-seg` on a tiny disposable dataset.
5. Verify existing box-only databases migrate cleanly with automatic backup and zero data loss.

## Risks and decisions

- **Mixed boxes and polygons in one image:** Decide whether `yolo-segment` converts boxes to 4-corner rectangles by default or skips them with a warning; default to explicit user choice in the export form (with clear count preview) so training labels are never silently altered.
- **Self-intersecting polygons:** Keep drawing simple (don't block clicks mid-draw), validate non-zero area on close, and warn rather than crashing on self-intersection.

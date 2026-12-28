# 03 · Reproducible image preprocessing

**In progress.** Requires [01](01-project-images.md) for real previews and [02](02-annotation.md) for transformed labels. The [panel](../../client/src/components/preprocess/PreprocessPanel.tsx) runs its steps on project images through Python. Only the practice sample uses a CSS approximation.

## 03.1 · Preview real pixels

- [x] Compare [client operation definitions](../../client/src/components/preprocess/types.ts) with [ImageProcessor](../../vision/README.md). Start with grayscale and brightness/contrast. Map each supported parameter, range and color convention. Clearly disable unsupported operations.
- [x] Match every editor step to `apply_pipeline`. `toPipeline` in the operation definitions converts the settings, and [a contract test](../../server/test/preprocess.contract.test.ts) runs each step with its defaults and limits.
- [x] Send the image name, content fingerprint and ordered enabled steps to a bounded [Python command](../../vision/project_preview.py). Validate inputs against supported operations and call `apply_pipeline`. Convert OpenCV color order once at the display boundary.
- [x] Switch between the original and processed image. Debounce edits, cancel stale runs and identify a failing step without losing the recipe.
- [ ] Match zoom between the two views once the editor has [zoom](02-annotation.md).

## 03.2 · Save recipes and protect labels

- [x] Save named, versioned recipes per project. Preserve disabled steps and their order.
- [x] Pin an exact recipe revision to each [export](05-datasets.md).
- [x] Move boxes through resize, letterbox, flip, crop and rotate with [explicit coordinate transforms](../../vision/labels.py). Map box corners in pixel space, clip to output bounds, then normalize again. Report cut and dropped boxes, and refuse a size change that labels cannot follow.
- [x] Use the same transforms for labeled [exports](05-datasets.md), and record the dropped boxes there.
- [ ] Add batch processing with progress, cancellation and an output directory separate from originals. Publish completed output only after validation.

## Acceptance

Use a color chart and an off-center box on a non-square image. Compare the decoded preview with the Python result for the same input at full resolution. Confirm correct red and blue channels. Verify letterbox and inverse mapping within one pixel. Crop through one box and exclude another, then check clipping and the dropped-label report. Restart, reload the recipe and repeat. Cancel a batch and confirm originals and prior exports are unchanged.

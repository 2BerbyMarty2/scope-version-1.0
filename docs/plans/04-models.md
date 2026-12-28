# 04 · Model management and inference

**Built**, apart from the later extensions. Requires [01](01-project-images.md) for images and local services. Use [02](02-annotation.md) before accepting predictions into annotations.

## 04.1 · Run one local model

- [x] Remove the simulated 42% entry in [models.ts](../../client/src/data/models.ts). Show an unavailable action until the corresponding transfer works. Keep catalog support, weight presence and runtime readiness separate.
- [x] Start with the existing `leaf-detection-v1` weights if the local runtime supports them. Resolve registered model and image IDs on the server. Report missing dependencies, incompatible tasks and unavailable devices before starting.
- [x] Run one image through a local detection worker. Return model revision, class names, confidence scores, timing and boxes mapped back to original pixels. Overlay predictions with a confidence filter. Leave stored labels untouched.
- [x] Keep suggestions separate from annotations. Require an explicit class mapping and acceptance action before saving any suggestion. Prevent duplicate acceptance.

Done 2026-12-28. Boxes come back as fractions of the upright image, like saved labels, with the image's pixel size. The device is chosen automatically (Apple GPU, CUDA, else CPU).

## 04.2 · Manage model files

- [x] Extend [catalog metadata](../../model-info/README.md) with reviewed download sources, expected sizes, integrity information and license details. Enable transfers only for entries with verified sources.
- [x] Connect [ModelAction](../../client/src/components/models/ModelAction.tsx) to queued, downloading, verifying, complete, cancelled and failed states. Stage partial files outside recognized model folders. Publish verified files atomically and refresh the library.
- [x] Support trusted local imports with metadata validation and a unique ID. Keep IDs stable when renaming. Before removal, show affected projects and history, require confirmation and provide recovery.

Downloads are offered for the five YOLO11 detection sizes. GitHub publishes no checksums for that release, so the recorded ones are from a fetch on 2026-12-28.

## Acceptance

Verify a known image and a no-detection image. Check overlay alignment after resizing. Reject a suggestion and confirm labels remain identical. Interrupt a transfer, simulate insufficient disk space and supply an invalid file. Each must leave prior weights usable. Confirm a completed model appears once after restart.

## Later extensions

Add video-file inference with frame selection and cancellation. Treat live camera use as a separate opt-in action with a visible stop control. Release the camera when leaving the view.

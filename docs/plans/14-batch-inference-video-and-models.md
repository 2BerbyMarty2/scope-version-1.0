# 14 · Warm inference, batch and video runs, and wider model library

Drafted 2026-12-28. Closes the remaining gaps in [04 · Model management and inference](04-models.md): avoiding cold Python startups on every image, running models on whole folders and video files, expanding verified downloads, and evaluating trained models.

## Goal

- Make single-image suggestions fast after the first call by keeping a warm Python inference worker.
- Run a detection (or segmentation) model across a whole folder and review suggestions with a queue filter.
- Run inference on local video files with frame stride selection, cancellation and optional frame capture into a project.
- Expand verified model downloads and add notes + held-out evaluation for trained models.

## 14.1 · Persistent warm inference worker

- [ ] Add a long-lived JSON-lines worker mode (`python -m vision.project_predict --serve`) that loads one model by server-resolved path and serves subsequent image prediction requests without restarting PyTorch/Ultralytics.
- [ ] Manage the worker in [ModelInference.ts](../../server/src/ModelInference.ts):
  - Reuse the worker while the same model ID is requested; reload cleanly when the model ID changes or the weights file revision changes.
  - Shut down the worker automatically after an idle timeout (e.g. 5 minutes), on server shutdown, or immediately before [TrainingRuns.ts](../../server/src/TrainingRuns.ts) starts a training job so GPU memory is released.
  - Cancel in-flight requests cleanly (respawn worker on hard timeout or abort).
- [ ] Test: two consecutive predictions reuse one PID and the second call is significantly faster; switching models reloads cleanly; starting a training job stops the idle inference worker first.

## 14.2 · Batch folder inference and review queue

- [ ] Add a cancellable batch inference job (`BatchInference.ts`, following the job pattern in [12.1](12-background-exports-and-formats.md)): runs the warm worker across all readable images in a confirmed folder with a confidence floor and optional "unreviewed images only" filter.
- [ ] Store batch suggestions separately from human labels (temporary table `image_suggestions` keyed by project, directory, filename and fingerprint — never mixed into `annotations` or datasets until accepted). Clear stale suggestions when an image's fingerprint changes or the user clicks "Clear suggestions".
- [ ] Add a "Run on folder…" action in [SuggestionPanel.tsx](../../client/src/components/suggest/SuggestionPanel.tsx) showing progress (`done / total`) and cancel.
- [ ] Add a filter bar to [ProjectImageList.tsx](../../client/src/components/annotate/ProjectImageList.tsx): All / Unreviewed / Has suggestions / Empty / Needs check (implements the review-queue idea in [IDEAS.md](../IDEAS.md)).
- [ ] Allow per-image "Accept all matching" (only after class mapping is set, deduplicating against existing boxes with IoU ≥ 0.8 as today) while keeping each acceptance an explicit user click.
- [ ] Test: batch run across 10 images populates suggestions without changing `reviewed` counts; leaving the page lets it finish or cancel cleanly; accepting on one image updates only that image's annotations.

## 14.3 · Video file inference

- [ ] Add video file picking and metadata probing (duration, FPS, frame count, resolution via OpenCV) in `file_manager` / `vision/video_predict.py`.
- [ ] Add a server job + route (`POST /api/project-images/predict-video`) that samples frames at a user-selected stride (e.g. every N frames or every X seconds), runs detection through the server-resolved model ID, streams progress and supports cancellation.
- [ ] Build a Video inference panel (accessible from a project or Annotate) to scrub sampled frames with overlaid boxes and export selected frames (+ optional accepted boxes) into a picker-confirmed project folder.
- [ ] Keep live camera capture out of this phase unless explicitly requested; if added later, follow Plan 04's opt-in + visible stop + unmount-release rules.

## 14.4 · More model downloads, notes and trained-model evaluation

- [ ] Verify release URLs, file sizes, licenses and SHA-256 checksums for `yolo11*-seg` and `yolo11*-cls` in `model-info/`, and add their `download` blocks once their runtimes are wired. Keep unsupported models clearly badged until runnable.
- [ ] Add optional user notes on trained models (`notes` field in `models/<id>/model.json` and editable panel on [ModelPage.tsx](../../client/src/pages/ModelPage.tsx)).
- [ ] Add on-demand evaluation (`vision/evaluate.py` + `POST /api/models/:id/evaluate`) that runs `model.val()` offline against a chosen exported dataset's validation or test split, writes the resulting metrics (`map50`, `map5095`, precision, recall, dataset name, evaluatedAt) to `models/<id>/model.json`, and displays them in [Performance.tsx](../../client/src/components/model-page/Performance.tsx) instead of "Not measured yet".
- [ ] Optional follow-up: torchvision runtime adapter (`vision/torchvision_predict.py`) to unlock `supported` status for catalog ResNet / Faster R-CNN / Mask R-CNN models.

## Acceptance

1. Run single-image prediction twice on the same model and verify the second call reuses the warm worker without re-importing Ultralytics.
2. Run batch inference on a folder of 20 images, filter the image list to "Has suggestions", accept suggestions on 2 images, and verify the other 18 remain unreviewed with zero saved boxes.
3. Run video inference on a short 5-second test clip with a 1-second stride, cancel midway once (confirm clean stop), then complete and save 2 frames into a project folder.
4. Evaluate a trained model on a demo export's `val` split and confirm its Performance panel displays the measured mAP and dataset name after reload.
5. Update [FEATURES.md](../FEATURES.md), [KNOWN_ISSUES.md](../KNOWN_ISSUES.md) and [GuidePage.tsx](../../client/src/pages/GuidePage.tsx).

## Risks and decisions

- **GPU memory contention:** A warm inference worker holds VRAM/unified memory. Stopping it automatically before training or speed tests prevents surprise OOM failures.
- **Suggestion storage bloat:** Cap stored batch suggestions per project (or expire on project delete / folder unassign) so SQLite stays compact.
- **Video codecs:** OpenCV's bundled FFmpeg handles common `.mp4`/`.mov`/`.mkv` files; return a clear message for unsupported codecs rather than a raw traceback.

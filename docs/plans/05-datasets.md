# 05 · Validate and export datasets

**In progress.** [The exporter](../../dataset_export/README.md) works for YOLO object detection. Requires [02](02-annotation.md). Original-image export can ship independently of [03](03-preprocessing.md). Start with YOLO object detection.

## 05.1 · Review a dataset

- [x] Add an export action to project Overview and show counts for reviewed, confirmed empty, unreviewed, missing and changed images. Include a per-class distribution.
- [x] Block export for unknown classes, invalid coordinates, unreadable selected files or changed source revisions, unless the user leaves those images out. List each problem image. Exclude unreviewed images by default.
- [ ] Open the image itself from a listed problem.
- [x] Choose training, validation and optional test percentages totaling 100. Record the seed and exact image assignments. Keep duplicates and related frames together. Warn when small datasets cannot cover each class in each split.

## 05.2 · Write a versioned snapshot

- [x] Freeze the selected source revisions, annotations, ordered class IDs and optional recipe revision. Map class IDs to contiguous integers starting at zero. Generate unique filenames from a running number and the original name.
- [x] Write paired `images/<split>` and `labels/<split>` folders, a `data.yaml` class list and a manifest. Convert top-left coordinates to normalized center x, center y, width and height. Represent confirmed negatives with empty label files.
- [x] Stage output within a writable destination. Read it back, verify pairing, dimensions, bounds and split counts, then publish under a new version. On error, leave earlier snapshots intact.

## 05.3 · Reuse datasets

- [x] Record each finished export in the project and list them on Overview. Say when a folder is gone.
- [ ] Let [training](06-training.md) select one.
- [ ] Add a dataset folder that was exported earlier or moved.

## Acceptance

For a box at x=0.10, y=0.20, width=0.40 and height=0.30 in class zero, expect `0 0.30 0.35 0.40 0.30`. Convert the exported row back and compare the overlay. Test duplicate filenames, one empty image, invalid labels and a missing photo. Repeat with the same seed and unchanged inputs. Require identical memberships and no image overlap. Confirm a previous snapshot remains readable after label edits.

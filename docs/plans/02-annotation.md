# 02 · Save and recover annotations

**In progress.** The editor saves reviewed images in SQLite, including empty reviews. [Boxes](../../client/src/components/annotate/types.ts) use fractional image coordinates. Completed edits autosave. Empty reviews and relabeling a replaced image require confirmation.

## 02.1 · Define saved labels

- [x] Keep a project class list with stable ID, name, color and display order. Prevent deletion while any image references the class.
- [ ] Add class renaming to the editor. Keep the ID so existing boxes follow the new name.
- [x] Save one record per project and image with source revision, oriented width and height, edit revision, review state and boxes. Distinguish unreviewed photos from confirmed empty photos.
- [x] Store fractional top-left x, y, width and height relative to the displayed image pixels. Exclude letterbox margins. Validate finite coordinates, positive area, bounds and class membership on save.
- [x] Save changes in a transaction with the expected revision. On a stale revision, keep the local draft and offer reload or recovery. Never silently overwrite another tab’s changes.

## 02.2 · Connect the editor

- [x] Load classes and labels when an image opens. Provide an explicit save action and an empty review action.
- [x] Autosave after a completed draw, move, resize, deletion or class edit. Coalesce rapid changes and track pending saves by image ID.
- [x] Show saving and saved status. Keep edits available to retry when saving fails. Warn before departure if the browser cannot keep a recovery draft.
- [x] Recover unsaved drafts after a server restart, reload or browser history navigation in the same tab. Offer a download if the saved annotations or source changed.
- [x] Show reviewed and remaining counts for the confirmed folder. Add previous and next image controls that cross thumbnail pages. Older reviews without a file revision and files that have changed need to be opened again before they count.
- [ ] Add zoom, pan, undo and redo. Keep undo history scoped to the current image. Ignore shortcuts while typing.

## Acceptance

1. Box two same-named photos from different directories, mark a third as empty and leave a fourth unreviewed. Restart the app. Verify all four states and exactly three reviewed photos.
2. Resize the browser and zoom the image. Compare restored box corners with the source coordinates within one pixel.
3. Stop the service during save, restore it and retry. Verify no duplicate boxes. Repeat with simultaneous edits in two tabs and verify conflict handling.
4. Replace a source image with a different aspect ratio. Require review before displaying old labels as valid.

## Later extensions

Add polygon support with explicit shape types, vertex editing and compatible exports. Offer [model suggestions](04-models.md) separately from human labels. Keep suggestions out of saved datasets until accepted.

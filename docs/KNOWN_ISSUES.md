# Known issues and limitations

## Work that can disappear

| Trigger | Effect | Current precaution |
| --- | --- | --- |
| Leave [Annotation](../client/src/pages/project/AnnotationTab.tsx) or reload | Practice boxes and preprocessing steps not saved as a recipe can disappear. An interrupted annotation save can leave a draft. | Save preprocessing steps as a recipe before leaving. Reopen the real image in the same browser tab to recover a draft. If the source changed, download the draft before continuing. |
| Copy or move a labeled folder to another disk | Images show as unreviewed until opened. Labels return when each unchanged image is opened. | Assign the new folder and remove the old assignment first. |
| Swap filenames, or replace an image and rename it at the same time | Labels stay in the database but may not reconnect. | Rename labeled images to names not already used in the folder. |
| Delete a project | The project loses its labels, recipes, graph and run records. Run folders go to the Trash when possible. | [Back up the database](DEVELOPMENT.md#project-database) and copy any run files you want to keep first. |
| Clear site data before importing legacy projects | Unimported browser records can disappear. | Use Review browser import from the original browser profile and app address first. |

## Misleading indicators

- Image browsing scans the immediate folder for PNG, JPEG and WebP files. The native picker confirms a folder the first time; it is then remembered for reading until you choose Forget, unassign it or delete the project.
- Model suggestions are not saved. Changing the image, reloading or running again discards them, and dismissed ones come back on the next run.
- A suggestion counts as already labeled only if a box of the same class nearly matches it (overlap of 0.8 or more).
- Every run starts Python and loads the model again, so it takes a few seconds.
- Export and preprocessing jobs are forgotten when the server restarts. Cancelling one removes unfinished export folders that appeared in the destination during the run, which could include another S.C.O.P.E. server's.
- Only YOLO exports can be trained on.
- 16-bit grayscale images are contrast-stretched in the preprocessing preview only, before the steps, so steps such as thresholds see different input than a folder run or export. Folder runs, exports and thumbnails still show them almost white.
- After importing a project file, labels return only as each image is opened; dataset export does not count them until then. Remove an old folder path that differs first.
- A run can only be resumed if it finished an epoch and its dataset export is unchanged.
- In the dev server, a finished model download or a model added from a run (by you or an agent) reloads the open page, so unsaved input there is lost.
- With Look and train, an agent starts, cancels and publishes without a click in the app. Whether it asks first depends on the agent app.
- Folder preprocessing continues after you leave Annotation. Return to the project to check progress.
- Removing the last box, by deleting or undoing, is saved only after you choose "Mark as reviewed (empty)". Until then the saved image keeps that box.
- Undo does not cover adding or renaming a class.
- In a built app, a model added from History appears after a reload.
- Deleted runs go to the Trash, so disk space is freed only when it is emptied. If the Trash can't be used when a project is deleted, its run folders stay in `data/.scope/runs`.
- If CUDA runs out of memory in the first epoch, Ultralytics lowers the batch size by itself. The page still shows the size you asked for; the log says what was used.
- Just after the computer wakes, an active training run can show as interrupted. Switch away from the page and back to read it again.
- Preprocessing results larger than 1600 pixels on a side are shown reduced. The size in the panel is the real one. The practice sample still uses an approximation.
- Rotating by anything but a quarter turn makes boxes looser, because a box stays upright and grows around the turned object.
- A moved dataset appears missing until you add it again from Overview. Choose an assigned directory containing its manifest or the dataset folder directly inside it.
- Transparency is dropped before preprocessing, so transparent areas can show their hidden color.
- Device compatibility figures are estimates. An unavailable hardware reading leaves uncertainty about the result.

## Moving the workspace

- A training run made before the workspace moved can't be resumed (plan 17.3).
- Moving the folder while the app writes to it, or during training, can lose that work.
- `models/` stays in the app folder and is shared by every workspace.
- A copied workspace keeps its ID, so work done in one copy never reaches the other.

## Development environment

- Sandbox restrictions can prevent CPU and memory reads. The [baseline test run](memory/sessions/2026-12-28.md) passed with local hardware access.
- The client ships as one JavaScript chunk of about 1,040 kB (294 kB gzip), and the build warns about it. Splitting the larger pages was measured on 2026-12-29 and not kept: see [the notes](memory/sessions/2026-12-29.md).
- Git ignores new model folders. Back up published and imported models separately, including their weights and `model.json`.

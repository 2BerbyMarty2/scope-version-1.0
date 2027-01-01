# Selected Annotation sidebar direction

Keep **Images**, **Annotate**, and **Preprocess** in the same right sidebar. Use the current project header, canvas and theme tokens to tie the three panels together.

| Tab | Selected panel | What to carry forward |
| --- | --- | --- |
| Images | [Guided review, left panel](04-guided.png) | Folder picker, review progress, **Open next unreviewed**, a thumbnail queue, and a collapsible Reviewed section. |
| Annotate | [Visual workspace, middle panel](03-visual.png) | Selected-box crop, class and pixel coordinates, boxes on this image, and a compact class palette. |
| Preprocess | [Compact workspace, right panel](02-compact.png) | Recipe selector, ordered steps with inline values, enabled checkboxes, **Add step**, and **Save recipe**. |

## Details to carry into the app

- **Images.** Find the next unreviewed image across the entire folder, continuing from the current image and wrapping once if needed. Keep Previous and Next in the existing navigation bar. When all images are reviewed, show completion in place of the action.
- **Annotate.** Show the inspector when a box is selected. Keep the box list and class palette available while drawing. Display X, Y, width and height in pixels while preserving the existing fractional coordinates in storage. Apply valid edits through undo history. Keep model suggestions in a collapsed section when enabled.
- **Preprocess.** Use one enabled control per step. Show the most-used settings inline and let steps with several parameters expand. Retain the app's existing OpenCV value ranges and recipe revision behavior. Keep **Run on folder** reachable and leave the annotation save shortcut with annotation saving.

Use the existing sidebar width as the first layout check. On narrower screens, stack step values under the step name and place box coordinates in two columns.

The screenshots are concept references. [Current screenshots](../annotation-current/README.md) show the existing app, and [Refined sidebar](01-refined.png) remains an alternative reference.

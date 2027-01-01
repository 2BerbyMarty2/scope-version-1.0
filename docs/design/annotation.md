# Annotation editor redesign

The editor should keep the open image, active class and review state visible together. Today, opening an image switches the sidebar away from the image list. Keep the image list available while labeling and give the canvas the remaining space.

[Open the interactive wireframe](annotation-wireframe.html)

## Desktop layout

| Area | Contents |
| --- | --- |
| Left panel | Data source selector, folder actions, reviewed count, All / Unreviewed / Reviewed filter, and a compact image list with thumbnails. Keep the current row visible during sequential work. |
| Canvas | Filename and image size at the top. Keep undo, redo, zoom and fit together. Put the image and overlays in a stable, full-height viewport. |
| Right panel | **Label** shows the active class, classes and boxes on this image. **Preprocess** shows the recipe, steps and comparison controls. Only enabled tools from project Settings appear. |
| Bottom bar | Previous and Next, position in the source, save or review status, and the primary action. Keep this bar visible while either panel scrolls. |

Start with a 208 px image panel and a 272 px tool panel on wide screens. Both can collapse. Use the existing dark theme tokens and reserve the accent for selected controls and the primary action. Show review state in text alongside any color marker. Give the active class its shortcut number and a visible selected state.

## Label a sequence

1. Choose a managed dataset or linked folder and open an image. The current image and filter stay visible during editing.
2. Select a class and drag a box. Selecting a box on the canvas highlights its row in the tool panel. Selecting a row highlights the box.
3. Use **Review empty** on an image with zero boxes. Show **Saving…**, **Saved**, **Reviewed · empty**, or a specific recovery message near the primary action. Keep review state distinct from whether edits have been written.
4. Use **Save & next** for an explicit sequential action. Keep A / D, 1–9, Ctrl/Cmd+S and Ctrl/Cmd+Enter. Make the filter's scope clear. Thumbnail filters leave Previous and Next on the full source, as they do today.

Place optional model suggestions below the box list in a disclosure. Surface the count when results are ready. Accepting a suggestion adds an editable box through the existing annotation flow.

## Preprocess and hand off

Switching between Label and Preprocess keeps the image and annotation draft. Keep an explicit **Original / Preview** switch and make the box overlay optional. Put clipped or removed box warnings beside the preview, with the affected count. Match the existing behavior for zoom when dimensions change.

Keep **Run on folder** by the recipe controls. Link to the project's **Output** tab for naming, organizing and downloading results when enabled. Keep palette, review controls and shortcuts out of the way in a preprocessing-only project. [Project workflow plan](../plans/18-project-workflows.md)

## Narrow screens and recovery

Below the desktop breakpoint, make the canvas full width. Use **Images** and **Tools** buttons to open their panels one at a time below the canvas. Preserve source, filters, scroll position and active tool when they collapse. Keep navigation and the review action within reach. Return focus to the button when the panel closes.

When no image is open, provide a source picker and a way to try the sample. Use the same banner above the canvas for a changed file, failed save or recovered draft so the message appears even with both panels closed. Keep reload and draft recovery actions available from the banner. Preserve the existing safeguards when switching images.

## Implementation and review

- Restructure the [Annotation page](../../client/src/pages/project/AnnotationTab.tsx) around persistent image browsing, a shared canvas and contextual tools. Reuse the existing [annotation document hook](../../client/src/components/annotate/useAnnotationDocument.ts) for saves, review and recovery.
- Keep a single [image list](../../client/src/components/annotate/ProjectImageList.tsx) instance mounted across tool switches so selection, scroll and folder access survive.
- Start with the layout and labels. Wire collapsible panels, Save & next and focus behavior against the current editor once the layout is agreed.
- Check desktop and narrow screens with a large folder, long filenames, lots of classes, and both tools enabled individually. Try keyboard-only navigation, drawing and resizing boxes, reviewing empty images, preview errors and recovering a draft. Verify that moving between tools keeps the current image and that the canvas gets more room when a panel collapses.

The wireframe uses sample data and demonstrates mode selection and panel behavior. Save, annotation editing and folder actions are depicted for review.

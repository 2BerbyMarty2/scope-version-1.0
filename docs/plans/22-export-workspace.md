# 22 · Export workspace

Implemented · Depends on 18 and 20 · Project → Export

Move the full export forms out of Overview into a dedicated Export tab between the editor and Training. Keep a compact summary and a “Go to Export” link on Overview.

Users should be able to change a filename pattern, see where the files will go and start the export without scrolling past a long table. Keep the existing delivery session, export formats, folder permissions and job lifecycle. No server or storage changes planned.

| Configuration · 38% | Output preview · 62% |
| --- | --- |
| Source folders and selected count | Included count, estimated size and exclusions |
| Content and preprocessing | Warnings and required confirmations |
| Naming, layout and advanced numbering | Folder tree or file list |
| Save as default and destination | Scrollable preview with refresh |

A sticky footer spans both columns and shows readiness and one action for the selected destination.

## 22.1 · Give Export a project page

- [x] Restore `/project/:id/output` in `App.tsx` as a guarded route for `OutputTab.tsx`. Keep the saved workflow key `output` and display “Export” in project navigation. Respect hidden tabs, configured start tabs and the existing fallback for disabled routes.
- [x] Make `OutputTab` render the existing `ProjectOutputSection` once. Remove its separate forms and remove the full section from `OverviewTab`. Reuse the dashboard export card for the summary, with an empty state for new projects. Keep the old `#project-output` anchor on the summary for bookmarks.
- [x] Point workflow steps, dashboard actions and job links at the new page. Keep the proposal notice on Overview. Review should open Training dataset on Export, resolve the proposal by ID for this project and handle expired proposals. Opening a link must never start an export.
- [x] Keep Previous exports below the form. Reuse `ExportList` and `FindExports` from `DatasetExport` once, preserving refresh after creation or discovery. Label the list “Previous training datasets” and show it when training exports are enabled. A permanent history of file deliveries and ZIP downloads is outside this change.

**Check** direct links, refresh, Back, hidden Export, and projects that start on Export. Leave during a job and return to verify progress reconnects without starting a second job.

## 22.2 · Restructure the form

- [x] In `ProjectOutputSection.tsx`, use the page’s single “Export” heading. Rename the mode buttons “Files & labels” and “Training dataset”. Preserve workflow visibility, single-mode projects and automatic opening of training proposals. Leave the training form unchanged.
- [x] In `DeliveryExport.tsx`, replace the repeated introduction and nested cards with one divided panel. Use the existing dark theme tokens. Stack configuration, preview and actions when the columns no longer fit. On phones, let users collapse configuration while reviewing output.
- [x] Group controls in the order above. Show each source name once and use a second line only for a distinct path. Keep folder confirmation and reprocessing warnings visible. Explain review requirements beside the selected content option.
- [x] Put start index and padding under “Advanced numbering”. Keep the pattern visible with an “Insert token” menu and an example from the first valid preview item. Preserve the existing pattern rules and Save as default action.

**Check** that changing screen width or expanding a section preserves the current selections and that long folder names wrap without widening the page.

## 22.3 · Make the preview easy to scan

- [x] In `DeliveryPreviewPanel.tsx`, keep the summary and Refresh preview above the scrolling results. Show labeled, confirmed empty and excluded counts when relevant. Keep collisions, skip options and clipped or dropped box confirmations accessible in both views.
- [x] Default to Folder tree. Build branches from the returned `outImagePath` and `outLabelPath` values using a pure helper. Include `manifest.json` in every mode and `classes.txt` when exporting labels. Show the requested folder name with a version placeholder until the job returns the actual name.
- [x] Use keyboard-accessible disclosure buttons. Render expanded branches on demand and limit visible rows with a Show more action. Count all eligible items even when only a subset is visible.
- [x] Keep File list for comparing source, output, dimensions and box counts. Show the shared root once. Make full paths available to keyboard and touch users. Keep item errors visible.
- [x] Reuse the debounced preview in `useDeliverySession.ts`. Distinguish updating, empty, failed and ready states. Switching views should preserve settings and avoid another preview request.

**Check** both views against actual output for all three content modes, grouped and flat layouts, duplicate names, skipped errors and a folder larger than the initial display limit.

## 22.4 · Keep export actions in reach

- [x] Keep all three destinations in configuration. Show the existing native folder picker only for an external folder. Use a footer scoped to the export section so it leaves the screen with the section.
- [x] Show the current blocking reason or ready count and size alongside one primary action. Use “Save in project”, “Export folder” or “Build ZIP”. Offer Download only after the archive is ready.
- [x] Preserve existing validation, destination grants, progress, cancellation, failure and completion details. Ensure the footer never covers a focused control or the last preview row.

**Check** each destination with disposable data. Verify that an unresolved collision, missing destination or unconfirmed box change prevents export. Cancel a running job, retry and check that earlier versions remain intact.

## Verification

- [x] Add Vitest cases for path grouping, content-specific metadata files, token insertion and large previews. Run `corepack pnpm typecheck`, `corepack pnpm test`, `corepack pnpm lint` and `corepack pnpm build`.
- [x] Check desktop and phone widths, keyboard navigation, zoom and long paths. Recheck training proposals and workflows with only one export mode. Record results and update the Guide, feature inventory and handoff after implementation.

### Demo checks

Chrome at 390, 800, 1100 and 1500 px showed no horizontal page overflow. Used the demo project with workflow and proposal fixtures in the browser. Checked the Overview link, mode persistence, hidden-tab redirect, classic training-only view, valid and expired proposals, both preview views, all three content modes, grouped paths, collision resolution and missing external destination. Downloaded a ZIP with 60 images, 60 labels and both metadata files. The archive passed its integrity check.

### Follow-up verification · 2027-01-01

- Confirmed a temporary destination through the macOS picker. All 60 exported images matched the demo originals byte for byte.
- Reloaded during a resize export, reconnected to progress and cancelled after 7 of 60 writes. No staging folder remained. Retried with original images and verified that all 120 image and label files matched the earlier external export.
- Cropping to 160 × 220 affected 53 images. Export stayed disabled until confirmation and refreshing the preview cleared confirmation. Cancelled and retried the ZIP. Its 60 images had the requested dimensions, every label was in bounds and the manifest matched the preview (31 clipped, 62 dropped).
- Checked Space on the confirmation checkbox, Tab and Enter on preview controls, and configuration collapse. Chrome at 200% browser zoom had no horizontal page overflow at 320 and 640 CSS pixels in both views. At 200% root CSS zoom in a 640 px window, positioning the tab bar kept hidden tab labels inside its scroll area. Page width fell from 721 to 629 px. Focusing Settings scrolled only the tab bar.

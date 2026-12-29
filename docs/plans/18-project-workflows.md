# 18 · Project workflows and visible tabs

Proposed 2026-12-29. Choose the tools for each project at creation and change them later in **Project Settings → Workflow & tabs**. A workflow is an ordered guide through the tools. Changing it never executes a job, changes the project's task type or removes work.

## 18.1 · Choose a starting point

Use the same controls in [New project and Edit project](../../client/src/components/projects/ProjectFormDialog.tsx) and [Project Settings](../../client/src/pages/project/SettingsTab.tsx). Put a compact **Workflow** selector below the name, followed by the resulting tab list and **Customize**. Keep project creation on one form. Models and folders remain optional. Collapse model selection when the chosen workflow has no model tools.

| Starting point | Suggested steps in order | Optional tabs shown |
| --- | --- | --- |
| Organize files | Add images → group and rename → save copies | Data, Output |
| Process images | Add images → apply a recipe → name and save copies | Data, Editor, Output |
| Label images | Add images → draw boxes and review → export labels | Data, Editor, Output |
| **Process and label** | Add images → prepare images → draw boxes and review → organize and export | Data, Editor, Output |
| Train a detector | Add images → label → export YOLO → train → compare runs | Data, Editor, Output, Training, History |
| All tools | Show every available tool, including model suggestions and Graph | Data, Editor, Output, Training, History, Graph |
| Custom | Choose tools and arrange steps manually | User selection |

**Overview** and **Settings** stay reachable in every preset. Presets supply editable defaults. Save the actual choices so future preset changes cannot silently change an existing project. Keep the current six-tab layout and existing Overview export for projects without a workflow until the user opts in. Default new projects to All tools unless the user chooses a preset.

## 18.2 · Customize this project

Example for a project that only prepares labeled images:

```text
Workflow & tabs                                  Process and label ▾

Project tabs                   Editor tools
  Overview       Always on       [✓] Bounding boxes and classes
  [✓] Data                       [✓] Preprocessing
  [✓] Editor                     [ ] Model suggestions
  [✓] Output
  [ ] Training                 Output tools
  [ ] History                    [✓] Rename and organize
  [ ] Graph                      [✓] Processed images
  Settings       Always on       [✓] Annotation files
                                 [ ] Training dataset split

Start on      [ Data ▾ ]
Workflow      Add data → Process → Label → Organize → Export
Preview       Overview   Data   Editor   Output   Settings

[Restore preset]                            [Cancel] [Save changes]
```

- [ ] Let users enable tabs, select tools within them, reorder steps and choose a visible starting tab. Provide keyboard-accessible Move up/down controls. Overview shows the ordered steps, current progress and a **Continue** action. Users can revisit any step. Starting a project never automatically runs processing or export.
- [ ] Keep one editor and the existing annotation route. Display **Label**, **Process** or **Editor** according to enabled tools. Switching between labeling and processing retains the current image and draft. A step opens the correct panel. Suggestions require labeling and a compatible model to run.
- [ ] Show required changes before applying them. For example, adding Label enables the editor and boxes. Hiding Editor lists the steps it would remove. Prevent an empty editor, duplicate steps and an invalid starting tab. Keep input before operations, export after naming, and comparison after training when those steps are present. Allow Training from an existing YOLO export without requiring a labeling step.
- [ ] Keep History available independently for reviewing existing runs. Keep active job progress and cancellation accessible from Overview even if a tab is hidden. Save or recover drafts before leaving an editor. Hiding tools never cancels jobs or deletes data, models, recipes, exports or runs.
- [ ] Show the new tab bar and affected steps before saving. Cancel discards pending settings. Restore preset resets layout and step choices only. Changing one project leaves all others unchanged.

## 18.3 · Example workflow from photos to a named folder

1. **Data.** Import a folder or choose a Kaggle dataset using [Plan 17](17-managed-project-data.md). Select all images, a subfolder or a manual selection. Show the selected count.
2. **Process.** Preview a saved resize or crop recipe and pin its revision. For processing before labeling, create a derived set and label those resulting pixels. Keep originals intact. Record the source and recipe so Output never applies it twice.
3. **Label.** Draw boxes, assign classes and explicitly review empty images. For labeling before processing, transform the saved boxes with the pixels using [LabelTracker](../../vision/labels.py). Preview clipped or removed boxes and require review of affected images before exporting labels. Preserve the originals and their annotations.
4. **Organize.** Name the output folder, group by source subfolder or keep a flat layout, and set the file pattern, starting number and padding. Preview old and new paths together. Save reusable defaults per project. Also allow renaming a managed dataset or individual image in Data while retaining its stable ID and label history. Linked sources only support renaming output copies.
5. **Export.** Choose images only, labels only, or both. For paired output, default to reviewed images, including confirmed empty images. Report unreviewed exclusions. For image-only processing, allow all selected files without reviews. Choose **Save in project**, **Save folder elsewhere** via the native picker, or **Download ZIP**. Show counts, estimated size and a final preview before starting.

Example with folder name `tea-leaves`, pattern `leaf_{index:04}`, numbering from 1 and YOLO labels. This handoff needs no training split.

```text
tea-leaves-v1/
  images/leaf_0001.png
  images/leaf_0002.png
  labels/leaf_0001.txt
  labels/leaf_0002.txt
  classes.txt
  manifest.json
```

- [ ] Support original stem, source folder and index tokens. Use a reproducible sort by source relative path with stable ID as tie-breaker. Freeze the previewed selection and mapping for the job. Validate reserved names, path escapes, duplicate stems and case-insensitive collisions. Offer numbering to resolve conflicts. Never overwrite previous output.
- [ ] Use the same final stem for images and labels. Match extensions to actual encodings. Write an empty YOLO file for a confirmed negative. Include class order, source IDs, relative names, processing revision and output mapping in the manifest. Omit private absolute paths. For labels alone, show the exact filenames and dimensions they correspond to.
- [ ] Keep existing YOLO, COCO and VOC dataset exports as a separate **Training dataset** option with their required layouts. Treat the example folder as an image delivery format. Reuse background jobs, cancellation and validation. Stage outputs, check each pair, then publish a new version. Stream ZIP downloads without buffering the archive in the browser.

## 18.4 · Implementation order

1. **Project settings and current tabs.** Define a versioned optional workflow in [shared project validation](../../shared/src/projectSchema.ts). Persist it with project create, edit, partial updates and [project bundles](../../shared/src/projectBundleSchema.ts). Follow the [migration guide](../../.agents/skills/db-migration/SKILL.md) for storage changes. Preserve omitted settings on unrelated edits. Test old projects and bundles. Only offer tools available in the installed build.
2. **Navigation and steps.** Give [ProjectHeader](../../client/src/components/projects/ProjectHeader.tsx), [routes](../../client/src/App.tsx), [Overview](../../client/src/pages/project/OverviewTab.tsx), Guide links and shortcuts one shared list of visible destinations. Keep the project root as Overview. Apply the selected start tab when opening a project from Projects. A hidden deep link returns to Overview with a link to Workflow & tabs. Keep proposal review reachable. Tab visibility is a UI preference and grants no API, file or agent permissions.
3. **Output.** Start with existing confirmed folders and reuse the current editor, recipe and export services. Add naming preview, paired output, folder saving and ZIP downloads. Share the existing dataset export form between legacy Overview and Output. Avoid showing two copies in one project.
4. **Managed data.** Enable Data, in-project outputs, derived sets and managed renaming as [Plan 17](17-managed-project-data.md) delivers stable file IDs and storage. Enable Kaggle when its importer ships. Do not require Kaggle for local workflows.

## Acceptance checks

- [ ] Create a Process and label project and a Training project. Reload and verify different tabs, tool panels, step order and starting pages. Change one from Settings and verify the other stays unchanged. Round-trip the settings in a project file.
- [ ] Complete the example with no model, training run or graph. Verify output pixels, box alignment, class order, empty labels and identical names in ZIP and folder output. Repeat with labeling first and check that a crop is applied exactly once.
- [ ] Run image-only processing without classes. Test duplicate source names, invalid patterns, a changed source after preview, cancellation and low disk space. Verify originals and earlier outputs remain untouched.
- [ ] Hide and restore tabs with saved work, a running job and a bookmarked URL. Verify access to progress, draft recovery and prior results. Check the form and header with keyboard navigation and narrow screens. Run [repository checks](../../.agents/skills/verify/SKILL.md) against disposable projects.

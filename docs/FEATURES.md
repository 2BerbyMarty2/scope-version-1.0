# Feature status

Reviewed against the v2 source on 2026-12-29. “Available” means the described behavior exists in code. This inventory is not an end-to-end browser test.

| Area | State | What you can do today | Remaining work |
| --- | --- | --- | --- |
| Guide | Available | Follow twelve topics at `/guide` and open tools in a separate tab. | Keep instructions aligned with editor changes. |
| Projects | Partial | Create, edit, search and delete projects. Choose a workflow preset and customize visible tabs, tool panels, step order and starting page at creation or in Project Settings → Workflow & tabs. SQLite saves metadata, workflows, output defaults and assignments across app restarts. Import browser projects explicitly. Export and import a project as a file, and back up the database. | Project files summarize runs and exports. Images, weights and output files need separate copies. |
| Data & directories | Available | Import local folders, browse and download pinned Kaggle dataset versions (with connection verification), migrate existing linked folders into project storage (remapping labels and graph nodes), materialize derived processed datasets from saved recipes, rename datasets and files inline, import validated YOLO labels, and move removed datasets to recoverable Trash. | — |
| Model library | Available | Browse, filter, compare specifications and assign models. | Keep support labels in sync with runtime capabilities. |
| Model files | Partial | Download YOLO11 detection weights, import your own, rename and remove to the Trash. | Verified sources for other models. |
| Try a model | Partial | Run a downloaded detection model on an open project image, filter by confidence, and accept boxes into labels after matching classes. | Whole folders, video and other model types. |
| Device | Available | Review compatibility estimates, opt into diagnostics and run a speed test. | Verify hardware-specific results across platforms. |
| Annotation | Prototype | Autosave boxes, recover interrupted edits, record empty reviews, zoom and pan, undo and redo, rename classes, draw with pixel guides, resize from eight handles, hide overlays, filter the image list by review status, navigate the filmstrip, save and advance, edit a selected box in pixels, and jump to the next unreviewed image across the folder. Dynamic Label / Process / Editor label and tool panels follow the project workflow. | Polygons. |
| Preprocessing | Prototype | Configure steps and see the real Python result on a project image. Boxes follow the steps. Save steps as named recipes in the project, open earlier versions, and preprocess a whole folder. | Practice sample still uses an approximation. |
| Export tab | Partial | Open Export from the project header or Overview summary. Preview a folder tree or compare filenames in a list. Organize and export images, YOLO labels or both with live naming preview (`{stem}`, `{folder}`, `{index}`, `{index:04}`), collision checks, pinned recipes (with double-processing guard for derived sets), **Save in project**, folder delivery and streamed ZIP downloads. Also save reviewed images and boxes as versioned YOLO, COCO or Pascal VOC training datasets (in-project or external) in the background. | Segmentation datasets. |
| Graph | Available | Build flows that are saved per project; reassign items that are no longer assigned. | Define execution behavior. |
| Training | Partial | Train a detection model on an exported dataset, follow progress and logs, cancel and resume. A run goes on when the app is closed. The form warns when this computer may struggle. | — |
| Agent access | Partial | An agent app can list projects, datasets, models and training runs, and count images, through MCP. It can check dataset readiness. Look and train also allows export proposals and starting, cancelling and publishing training. Off by default; turned on in Settings, which shows the setup text. | Review proposals and choose the destination in Overview. Headless Claude Code passed six checks. Interactive Claude Code and Claude Desktop remain unverified. |
| History | Partial | See every run with its best metrics, compare runs on the same export, add a completed run to the model library, resume a stopped run and delete runs. | — |
| Settings | Available | Customize appearance, project order, graph grid and speed tests. View workspace storage usage by project, move the workspace safely, back up the database, export/import metadata files or verified portable `.scope-project.zip` archives, edit a project and configure Workflow & tabs. | Keep controls in sync as tools gain settings. |

## Data behind the model library

The repository tracks 36 catalog JSON files and one trained model, `leaf-detection-v1`. Its folder contains both `model.json` and a `.pt` file. Catalog membership, local availability and runtime support are independent. Check each on the model page.

See [known issues](KNOWN_ISSUES.md) for data-loss risks and [the roadmap](ROADMAP.md) for proposed work.

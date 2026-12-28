# Feature status

Reviewed against the v2 source on 2026-12-28. “Available” means the described behavior exists in code. This inventory is not an end-to-end browser test.

| Area | State | What you can do today | Remaining work |
| --- | --- | --- | --- |
| Guide | Available | Follow eleven topics at `/guide` and open tools in a separate tab. | Keep instructions aligned with editor changes. |
| Projects | Partial | Create, edit, search and delete projects. SQLite saves metadata and assignments across app restarts. Import browser projects explicitly. Export and import a project as a file, and back up the database. | Runs, exports and images are not part of a project file. |
| Directories | Partial | Assign paths and confirm read access to browse images. A confirmed folder is remembered for reading until forgotten. | Choosing a folder instead of typing its path, and saving output to assigned directories. |
| Model library | Available | Browse, filter, compare specifications and assign models. | Keep support labels in sync with runtime capabilities. |
| Model files | Partial | Download YOLO11 detection weights, import your own, rename and remove to the Trash. | Verified sources for other models. |
| Try a model | Partial | Run a downloaded detection model on an open project image, filter by confidence, and accept boxes into labels after matching classes. | Whole folders, video and other model types. |
| Device | Available | Review compatibility estimates, opt into diagnostics and run a speed test. | Verify hardware-specific results across platforms. |
| Annotation | Prototype | Autosave boxes, recover interrupted edits, record empty reviews, zoom and pan, undo and redo, rename classes, and step through images with folder progress. | Polygons. |
| Preprocessing | Prototype | Configure steps and see the real Python result on a project image. Boxes follow the steps. Save steps as named recipes in the project, open earlier versions, and preprocess a whole folder. | Practice sample still uses an approximation. |
| Dataset export | Partial | Save reviewed images and boxes as a versioned YOLO, COCO or Pascal VOC dataset, in the background, from Overview, with a repeatable split and an optional recipe. See earlier exports, add moved ones, open their folders and train on one. | Formats other than YOLO detection. |
| Graph | Available | Build flows that are saved per project; reassign items that are no longer assigned. | Define execution behavior. |
| Training | Partial | Train a detection model on an exported dataset, follow progress and logs, cancel and resume. A run goes on when the app is closed. The form warns when this computer may struggle. | — |
| Agent access | Partial | An agent app can list projects, datasets, models and training runs, and count images, through MCP. With Look and train it can also start, cancel and publish training. Off by default; turned on in Settings, which shows the setup text. | Exporting datasets; not yet tried from Claude Code or Claude Desktop. |
| History | Partial | See every run with its best metrics, compare runs on the same export, add a completed run to the model library, resume a stopped run and delete runs. | — |
| Settings | Available | Customize appearance, project order, sidebar, graph grid and speed tests. Edit a project and choose its default image directory. | Keep controls in sync as tools gain settings. |

## Data behind the model library

The reviewed checkout contains 36 catalog JSON files and one local trained model, `leaf-detection-v1`. Its folder contains both `model.json` and a `.pt` file. Catalog membership, local availability and runtime support are independent. Check each on the model page.

See [known issues](KNOWN_ISSUES.md) for data-loss risks and [the roadmap](ROADMAP.md) for proposed work.

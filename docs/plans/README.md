# Implementation plans

Phases 01 to 09 are built apart from the extensions listed in [HANDOFF](../../HANDOFF.md) and each plan. The checkboxes track proposed work. Mark a task complete only after its acceptance checks pass. Record the test outcome and any remaining limitations in the session notes.

| Phase | Depends on | First usable result |
| --- | --- | --- |
| [01 · Backend and images](01-project-images.md) | Existing file manager | Browse real project images without changing the originals. |
| [02 · Annotation](02-annotation.md) | 01 | Reopen a project with classes and boxes intact. |
| [03 · Preprocessing](03-preprocessing.md) | 01 for previews, 02 for labels | Preview and reproduce a saved pipeline. |
| [04 · Models and inference](04-models.md) | 01 for images, 02 for accepting suggestions | Run a local detector on one image. |
| [05 · Dataset export](05-datasets.md) | 02, plus 03 for processed exports | Produce a validated YOLO dataset. |
| [06 · Training and history](06-training.md) | 04 and 05 | Review a completed run and open its model. |
| [07 · Graph and dashboard](07-graph-dashboard.md) | 01 for storage, 02 and 06 for metrics | Restore diagrams and see real project progress. |
| [08 · Project restructure](08-project-restructure.md) | Existing v2 app | Built: standalone Fastify server, one install, shared contracts, components in feature folders. |
| [09 · Agent access](09-agent-access.md) | 06, 07 and 08.2 | Ask an agent about projects and image counts, then train through it. |

## Extension plans (10–22)

Built on top of Phases 01–09. Phases 10–12 are built. [Phase 16](16-verification-and-polish.md) records verification results.

| Phase | Depends on | First usable result |
| --- | --- | --- |
| [10 · Training lifecycle](10-training-lifecycle.md) | 06 | Delete old runs, clean up on project delete, and resume stopped runs from `last.pt`. |
| [11 · Directories, backups and preview](11-directory-workflows-and-backups.md) | 01, 03 | Pick folders natively when assigning, export/restore project bundles, browse old recipe versions, and fix 16-bit previews. |
| [12 · Background exports and formats](12-background-exports-and-formats.md) | 05, 09 | Exports survive page navigation, COCO/VOC formats work, and agents can propose exports for user confirmation. |
| [13 · Polygons and segmentation](13-polygons-and-segmentation.md) | 02, 03, 12.2 | Draw and track polygons, export YOLO-Seg datasets, and run/train YOLO11-seg models. |
| [14 · Warm inference, batch and video](14-batch-inference-video-and-models.md) | 04, 12.1 | Fast warm inference, whole-folder review queue, video inference, more verified downloads, and trained-model evaluation. |
| [15 · Executable Graph flows](15-graph-execution.md) | 07, 12.1, 14.2 | Validate, preview and run multi-stage pipelines built on the Graph tab. |
| [16 · Verification and repo hygiene](16-verification-and-polish.md) | 01–09 | Real-data acceptance, Claude Code/Desktop MCP tests, cross-platform checks, Vitest, linting and open decisions. |
| [17 · Project data and Kaggle browsing](17-managed-project-data.md) | 11, 12 | Copy local or Kaggle datasets into projects and move or restore the workspace with its files. *(17.1, 17.2 and 17.4 built.)* |
| [18 · Project workflows and visible tabs](18-project-workflows.md) | 02, 03, 12 and 17 for managed files | Choose tabs and steps per project, then organize and export processed images and labels. *(18.4.1–18.4.3 built.)* |
| [19 · Data safety, full portability and UI polish](19-data-safety-portability-and-polish.md) | 17.2, 17.4, 18 | Move removed datasets to Trash, split client bundles, finish 17.3/17.5 portability and derived sets, and sequence Plans 14, 13 and 15. *(19.1–19.3 built.)* |
| [20 · Codebase structure and unified API layer](20-codebase-structure-and-api-layer.md) | 19 | Unify client `api/` layer, decompose `ProjectRepository.ts` and `server/src/`, thin oversized React tabs, and add one-command Python test runner. *(20.1–20.4 core built.)* |
| [21 · Smooth image switching in Label](21-annotation-image-switching.md) | 02, 20 | Keep the current image visible until the next image and its annotations are ready. |
| [22 · Export workspace](22-export-workspace.md) | 18, 20 | Move export forms to a dedicated project tab with a live folder preview and previous training datasets. |

## Start here

For configurable tabs, labeling workflows and named output folders, see [Plan 18](18-project-workflows.md). For project-owned datasets, start with [17 · Project data and Kaggle browsing](17-managed-project-data.md). The labeling, export, training and history path works. [10](10-training-lifecycle.md), [11](11-directory-workflows-and-backups.md) and [12](12-background-exports-and-formats.md) are built. Other work includes extensions ([13](13-polygons-and-segmentation.md) through [15](15-graph-execution.md)) and the remaining native dialog, hardware, MCP client and cross-platform checks in [16](16-verification-and-polish.md).

## Completion checklist for each phase

- [ ] Exercise the main workflow and at least one failure case with disposable data.
- [ ] Run the affected [development checks](../DEVELOPMENT.md) and verify changed screens at desktop and phone widths.
- [ ] Check that existing projects still open. Record any storage migration and recovery steps.
- [ ] Update the [feature inventory](../FEATURES.md), [known issues](../KNOWN_ISSUES.md), [Guide](../../client/src/pages/GuidePage.tsx) and [handoff](../memory/MEMORY.md) where behavior changed.

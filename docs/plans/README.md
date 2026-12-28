# Implementation plans

Phases 01, 02, 03 and 05 are in progress. The remaining plans are drafts. The checkboxes track proposed work. Mark a task complete only after its acceptance checks pass. Record the test outcome and any remaining limitations in the session notes.

| Phase | Depends on | First usable result |
| --- | --- | --- |
| [01 · Backend and images](01-project-images.md) | Existing file manager | Browse real project images without changing the originals. |
| [02 · Annotation](02-annotation.md) | 01 | Reopen a project with classes and boxes intact. |
| [03 · Preprocessing](03-preprocessing.md) | 01 for previews, 02 for labels | Preview and reproduce a saved pipeline. |
| [04 · Models and inference](04-models.md) | 01 for images, 02 for accepting suggestions | Run a local detector on one image. |
| [05 · Dataset export](05-datasets.md) | 02, plus 03 for processed exports | Produce a validated YOLO dataset. |
| [06 · Training and history](06-training.md) | 04 and 05 | Review a completed run and open its model. |
| [07 · Graph and dashboard](07-graph-dashboard.md) | 01 for storage, 02 and 06 for metrics | Restore diagrams and see real project progress. |
| [08 · Project restructure](08-project-restructure.md) | Existing v2 app | Standalone Fastify server, shared schemas, feature-sliced web app, unified Python workspace. |
| [09 · Agent access](09-agent-access.md) | 06, 07 and 08.2 | Ask an agent about projects and image counts, then train through it. |

## Start here

The file bridge and real image browser are working. Project records and metadata now persist in SQLite. The remaining Phase 01 work is durable folder grants.

Phase 08 can run alongside the others. Do 08.1 and 08.2 before the long-running jobs in 04.2, 05 and 06, so those are built once on the standalone server.

For the shortest route to a useful labeling tool, finish 01 and the core of 02. Then export original images through 05. The optional extensions in each plan can wait until the core workflow passes.

## Completion checklist for each phase

- [ ] Exercise the main workflow and at least one failure case with disposable data.
- [ ] Run the affected [development checks](../DEVELOPMENT.md) and verify changed screens at desktop and phone widths.
- [ ] Check that existing projects still open. Record any storage migration and recovery steps.
- [ ] Update the [feature inventory](../FEATURES.md), [known issues](../KNOWN_ISSUES.md), [Guide](../../client/src/pages/GuidePage.tsx) and [handoff](../memory/MEMORY.md) where behavior changed.

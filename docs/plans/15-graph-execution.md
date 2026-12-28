# 15 · Executable Graph flows

Drafted 2026-12-28. Implements the "Optional execution" design outlined in [07 · Graph and dashboard](07-graph-dashboard.md). Requires [12.1](12-background-exports-and-formats.md) (background export & batch preprocessing jobs) and [14.2](14-batch-inference-video-and-models.md) (batch inference jobs) so every stage runs through unified, cancellable server jobs.

## Goal

- Turn saved Graph diagrams from documentation-only flowcharts into validated, explicitly triggered multi-stage pipelines (for example: Source Folder → Preprocessing Recipe → Batch Inference → Output Folder, or Reviewed Folder → Dataset Export → Training).
- Keep editing completely inert: drawing, moving or connecting nodes must never run anything.
- Preview every required write, compute step and folder confirmation before execution starts.

## Design rules

- **Explicit start only:** Execution lives behind a "Validate & Run" drawer/dialog, never a side effect of saving a graph.
- **Strict DAG:** Cycles, ambiguous fan-in (e.g. two incompatible models feeding one output without merge rules), unresolved node references, unsupported models, or write operations targeting read-only directories are rejected before a run can start.
- **Reuse existing engines:** The graph runner orchestrates [BatchPreprocess.ts](../../server/src/BatchPreprocess.ts), [DatasetExport.ts](../../server/src/DatasetExport.ts), [ModelInference.ts](../../server/src/ModelInference.ts) and [TrainingRuns.ts](../../server/src/TrainingRuns.ts) — it never duplicates image processing, export or training logic.
- **Native write confirmation:** Every output directory stage must be confirmed in the native picker during the pre-run checklist.

## 15.1 · Typed flow validation and node configuration

- [ ] Extend [graphSchema.ts](../../shared/src/graphSchema.ts) with optional node execution config (e.g. recipe ID/revision on a preprocessing node, split/seed on an export node, training defaults on a training node, confidence threshold on an inference node) while remaining backward-compatible with all existing saved graphs.
- [ ] Add a pure validator (`shared/src/graphValidator.ts`) that builds a topological order from a flow's nodes and edges and returns structured errors per node/edge:
  - Cycle detection.
  - Unresolved directory/model/recipe references.
  - Access-mode mismatches (`read` vs `write`).
  - Unsupported model tasks for the connected stage.
- [ ] Surface validation status in [GraphFlowBar.tsx](../../client/src/components/graph/GraphFlowBar.tsx) and per-node badges in [GraphNodeCard.tsx](../../client/src/components/graph/GraphNodeCard.tsx) only when the user opens "Run flow" (keeping freeform diagramming uncluttered).

## 15.2 · Dry-run preview and orchestrated execution

- [ ] Add `server/src/GraphRunner.ts` and routes under `/api/projects/:id/graph/runs`:
  - `POST /api/projects/:id/graph/runs/plan` — validates the flow on the server, resolves models/recipes/directories, and returns the ordered stage plan (inputs, expected outputs, required picker confirmations, estimated counts).
  - `POST /api/projects/:id/graph/runs` — starts one sequential graph run across the validated stages, chaining each stage's output (e.g. exported dataset ID or preprocessed folder) into the next stage.
  - `GET /api/projects/:id/graph/runs/:runId` and `POST /api/projects/:id/graph/runs/:runId/cancel` — reports per-stage state (`pending | running | completed | failed | cancelled | skipped`) and cancels the active stage cleanly.
- [ ] Enforce one active compute-heavy run at a time (sharing the lock with [TrainingRuns.ts](../../server/src/TrainingRuns.ts) when a graph includes a training stage).
- [ ] Add a "Run flow" dialog in [GraphTab.tsx](../../client/src/pages/project/GraphTab.tsx) showing:
  1. Ordered stage summary and any validation blockers.
  2. Native picker confirmation buttons for each write destination.
  3. Explicit "Start flow" button, live per-node highlight (`running` / `completed` / `failed`), and a Cancel button.

## 15.3 · Graph run history

- [ ] Persist finished graph runs in SQLite (bump `SCHEMA_VERSION` with migration + automatic backup) recording flow ID/name, snapshot of nodes/edges, stage statuses, timestamps and links to any produced export ID or training run ID.
- [ ] Show recent flow runs in a collapsible panel on [GraphTab.tsx](../../client/src/pages/project/GraphTab.tsx) and link training stages to [HistoryTab.tsx](../../client/src/pages/project/HistoryTab.tsx).

## Acceptance

1. Create a cyclic graph and click "Run flow"; verify execution is blocked with the cycle highlighted and zero jobs start.
2. Build a valid flow (Source Folder → Recipe → Dataset Export → 1-epoch Training), run dry-run preview, confirm the output folder in the picker, start it, and verify each stage advances in order and produces both a recorded export and a recorded training run.
3. Cancel a flow during stage 2 and confirm stage 3 is marked `skipped` and never starts.
4. Reload during an active flow and verify the UI reconnects to the live stage status.
5. Verify existing saved graphs without execution config still load and edit normally.

## Risks and decisions

- **Scope creep:** Keep the first version to linear or simple branching DAGs built from existing S.C.O.P.E. primitives (folder, recipe, export, inference, training). Do not add arbitrary script nodes or conditional loops.
- **Failure mid-flow:** Completed earlier stages (e.g. an exported dataset) stay recorded and usable; never delete already-published outputs when a later stage fails.

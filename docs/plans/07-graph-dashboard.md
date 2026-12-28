# 07 · Graph persistence and project dashboard

**Draft.** Requires [01](01-project-images.md) for project storage. Progress counts depend on [02](02-annotation.md) and comparisons on [06](06-training.md).

## 07.1 · Restore graph layouts

- [ ] Move the durable parts of [GraphTab](../../client/src/pages/project/GraphTab.tsx) into versioned project records. Store flow IDs, names, active flow, node positions, model and directory references, connection kinds, pan and zoom. Exclude transient drag and selection state.
- [ ] Keep [node references](../../client/src/components/graph/types.ts) stable across renames. Mark removed references as unresolved and offer reassignment. Preserve the rest of the diagram.
- [ ] Save after completed edits, show failures and protect newer edits from another tab. Keep grid and motion preferences in app settings.

## 07.2 · Complete Overview

- [ ] Replace the [dashboard placeholder](../../client/src/pages/project/OverviewTab.tsx) with counts for readable images, reviewed photos, boxes and classes. Link unfinished work to the editor. Show unavailable counts separately from known zeroes.
- [ ] Add the latest dataset export, active job, recent runs and a link to History. Surface failures with a relevant recovery action. Refresh from saved records after edits.
- [ ] Add comparison links for compatible runs. Show the evaluation dataset, model revision and metric next to each value.

## Acceptance

Create two named flows, move nodes and reload. Verify positions, edges, viewport and active flow. Unassign a directory and recover the broken reference without losing the graph. Open another project and confirm its flows stay separate. Cross-check dashboard totals against a fixture with reviewed, empty and inaccessible images. Verify a cancelled job cannot appear as completed.

## Optional execution

Treat execution as a separate design decision. Existing edges describe relationships. Before allowing execution, define inputs, outputs and ordering, reject ambiguous or cyclic dependencies and preview required writes and compute. Require an explicit start and expose cancellation through the job system. Editing a diagram must never start a job.

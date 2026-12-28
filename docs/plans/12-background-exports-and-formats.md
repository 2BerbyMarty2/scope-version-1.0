# 12 · Background dataset exports, extra formats and agent export

Drafted 2026-12-28. Builds on [05 · Dataset export](05-datasets.md) and [09 · Agent access](09-agent-access.md). Turns dataset exports into background jobs that survive page navigation, adds COCO and Pascal VOC export formats, and lets an agent prepare exports for user confirmation.

## Goal

- Navigating away from Overview no longer cancels an in-progress dataset export (or whole-folder preprocessing run).
- Export labeled detection datasets as YOLO (existing), COCO JSON, or Pascal VOC XML.
- Let an MCP agent inspect dataset readiness and stage an export proposal that the user approves with one click and a folder pick in the app.

## Storage and contract changes

- **Database** (bump `SCHEMA_VERSION` from 8 to 9 if adding a column, or store `format` inside the existing export JSON record — check whether `exports` uses a JSON payload column before bumping).
- **Shared schema** ([datasetSchema.ts](../../shared/src/datasetSchema.ts), [manifestSchema.ts](../../shared/src/manifestSchema.ts)):
  - Add `exportFormat = z.enum(['yolo-detect', 'coco-detect', 'voc-detect'])` defaulting to `'yolo-detect'` for backward compatibility with older manifests and saved exports.
  - Add `exportJobSchema` (`id`, `projectId`, `state`: `queued | running | cancelling | cancelled | failed | completed`, `phase`, `done`, `total`, `result`, `error`, `startedAt`, `finishedAt`).
- **Agent schema** ([agentSchema.ts](../../shared/src/agentSchema.ts)):
  - Add `datasetCheckSummary` (counts and problem totals, never filenames or paths) and `exportProposalSchema`.

## 12.1 · Background export jobs (and folder preprocessing)

- [x] Refactor [DatasetExport.ts](../../server/src/DatasetExport.ts) into a job manager (`ExportJobs`) alongside [TrainingRuns.ts](../../server/src/TrainingRuns.ts):
  - `POST /api/exports/jobs` validates the request, starts the Python export process detached from the HTTP request, and returns `{ jobId }` at once.
  - `GET /api/exports/jobs` and `GET /api/exports/jobs/:id` report live progress (`phase`, `done`, `total`), final `DatasetReply`, or error.
  - `POST /api/exports/jobs/:id/cancel` terminates the Python process and cleans up the unfinished staging folder.
  - Allow one active export per project (or globally) to avoid disk contention; keep recent finished jobs in memory (and record completed exports in SQLite as today).
- [x] Update [DatasetExport.tsx](../../client/src/components/export/DatasetExport.tsx) to reconnect to an active export job on mount, poll until completion, and show a cancel button that stays wired across tab switches.
- [x] Apply the same detached job lifecycle to [BatchPreprocess.ts](../../server/src/BatchPreprocess.ts) and [FolderRun.tsx](../../client/src/components/preprocess/FolderRun.tsx) so leaving the Annotation tab no longer aborts a folder preprocessing run.
- [x] Test: start an export, close the HTTP client, verify the export completes and records in SQLite; cancel mid-write and verify staging files are cleaned up and earlier exports stay untouched.

## 12.2 · Additional export formats (COCO JSON and Pascal VOC)

- [x] Split format writing inside [dataset_export/dataset.py](../../dataset_export/dataset.py) behind a writer interface while sharing split assignment, duplicate/frame grouping, preprocessing and box tracking:
  - `yolo-detect`: existing `images/<split>`, `labels/<split>`, `data.yaml`.
  - `coco-detect`: `images/<split>/` + `annotations/instances_<split>.json` (1-indexed image/annotation IDs, pixel `[x, y, w, h]`, `area`, `iscrowd: 0`, `categories` in project class order; confirmed empty images appear in `images` with zero annotations).
  - `voc-detect`: `JPEGImages/`, `Annotations/<stem>.xml` (`bndbox` `xmin/ymin/xmax/ymax` in pixels, `difficult: 0`), `ImageSets/Main/<split>.txt`.
- [x] Record `format` in `manifest.json` and extend [ExportFinder.ts](../../server/src/ExportFinder.ts) to recognize all three formats when re-adding moved exports.
- [x] Add a format selector to [DatasetExport.tsx](../../client/src/components/export/DatasetExport.tsx) and show a format badge in [ExportList.tsx](../../client/src/components/export/ExportList.tsx).
- [x] Filter trainable exports in [TrainingForm.tsx](../../client/src/components/training/TrainingForm.tsx), [TrainingRuns.ts](../../server/src/TrainingRuns.ts) and `/api/agent/projects/:id/datasets` so non-YOLO formats report `trainable: false` with a clear reason ("Training currently requires a YOLO detection dataset").
- [x] Test: verify exact pixel coordinate round-trips for a known box in both COCO and VOC, confirmed empty images, and rejection of COCO/VOC exports by `TrainingRuns.start`.

## 12.3 · Agent dataset check and export proposals

- [x] Add `GET /api/agent/projects/:id/dataset-check` (`Look only` level) returning aggregate counts (labeled, empty, unreviewed, problem count, per-class counts) using remembered read grants only — no paths, no filenames.
- [x] Add `POST /api/agent/projects/:id/export-proposals` (`Look and train` level) letting an agent propose split percentages, seed, format, `keepFrames`, `skipProblems` and an optional recipe ID/revision. Store pending proposals in memory or SQLite with a short expiry.
- [x] Register `check_dataset` (read-only) and `propose_dataset_export` (non-destructive) in [server/src/mcp/index.ts](../../server/src/mcp/index.ts).
- [x] Show pending agent export proposals on [OverviewTab.tsx](../../client/src/pages/project/OverviewTab.tsx) with a pre-filled "Review & choose folder…" button that opens [DatasetExport.tsx](../../client/src/components/export/DatasetExport.tsx) so the user confirms the destination in the native picker and starts the export.
- [x] Test: refused when access is off or `Look only` (for proposals); replies contain zero paths or filenames; accepting a proposal starts the export job and clears the banner.

## Acceptance

1. Start a dataset export, switch from Overview to Graph and back, and verify progress continues and finishes cleanly.
2. Export the same reviewed set as YOLO, COCO and VOC with the same seed; confirm identical train/val/test image membership across all three and verify a known box's coordinates in each format.
3. Confirm Training lists only the YOLO export as trainable and explains why the COCO/VOC ones are not.
4. From an MCP test client, run `check_dataset` and `propose_dataset_export`; confirm no paths leak, accept the proposal in Overview, pick a folder and verify the export completes.
5. Update [FEATURES.md](../FEATURES.md), [KNOWN_ISSUES.md](../KNOWN_ISSUES.md), [09-agent-access.md](09-agent-access.md) and [GuidePage.tsx](../../client/src/pages/GuidePage.tsx).

## Risks and decisions

- **No silent agent writes to arbitrary folders:** Agents never pick or write to user directories directly; proposals preserve the native-picker write boundary established in [DECISIONS.md](../DECISIONS.md).
- **Pascal VOC filenames:** VOC expects matching stems across `JPEGImages/` and `Annotations/`; reuse the existing running-number filename prefix so duplicate source filenames never collide.

## Built (2026-12-28)

- Jobs live in the server's memory (`ExportJobs.ts`), one at a time across dataset exports and folder runs. A restart ends and forgets them.
- The routes are `/api/exports/jobs`, `/api/exports/folder-runs` and `/api/exports/proposals`; a started job comes back whole, with `id`.
- No database change: `format` is in the export's JSON record and in `manifest.json`.
- VOC boxes count from 0. `JPEGImages/` keeps the original file types.
- A proposal lasts 30 minutes, one per project.
- A project can't be deleted while its export runs.

Checked: all test suites, and in headless Chrome: an agent's COCO proposal reviewed, exported and cleared, with Training still offering only the YOLO export. Not checked: leaving the page during a long export by hand (tests cover it), cancel from the screen, the new tools from Claude Code or Claude Desktop, the output in pycocotools or a VOC reader, Windows and Linux.

Open: no agent tool lists recipes, so an agent can't find a recipe's id and revision to propose.

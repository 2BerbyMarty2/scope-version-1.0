# 10 · Training lifecycle: delete runs and resume

Drafted 2026-12-28. Closes the remaining gaps in [06 · Training and run history](06-training.md): cleaning up old runs on disk, resuming stopped or interrupted runs, and showing device estimates on the Training tab.

## Goal

- Delete finished, cancelled, failed or interrupted runs from History and recover the disk space in `data/.scope/runs/<id>/`, without breaking any model already published to `models/`.
- Clean up a project's run folders when the project itself is deleted.
- Resume a cancelled or interrupted run from its saved `last.pt` checkpoint instead of starting over from epoch 1.
- Surface Device memory/runtime guidance right beside the Training form settings.

## Storage and contract changes

- **Database:** no table migration required. `TrainingRuns` already owns `runs` rows and `data/.scope/runs/<id>/`.
- **Shared schema** ([trainingSchema.ts](../../shared/src/trainingSchema.ts)):
  - Add `last: z.string().nullable().optional()` (relative path to `weights/last.pt`) and `resumedFromEpoch: z.number().int().nonnegative().optional()` to `workerStatusSchema`.
  - Add `resumable: z.boolean()` and `diskBytes: z.number().int().nonnegative().nullable()` to `Run` (computed by the server from the run folder).
- **Routes** ([training.ts](../../server/src/routes/training.ts)):
  - `DELETE /api/training/runs/:id` — own-page + `Origin` checks. Refuses `queued`, `running` and `cancelling` runs with 409.
  - `POST /api/training/runs/:id/resume` — own-page + `Origin` checks. Shares the single-active-run guard with `start`.

## 10.1 · Delete runs and clean up on project delete

- [x] Add `TrainingRuns.remove(runId)` in [TrainingRuns.ts](../../server/src/TrainingRuns.ts): reject if the run is active or cancelling; remove the `runs` row and move `data/.scope/runs/<id>/` to the Trash (via [file_manager/trash.py](../../file_manager/trash.py), falling back to safe removal inside the runs root only after verifying the resolved path stays under `runsDir`).
- [x] Keep any model previously published from that run in `models/<id>/` intact. Confirm History and Model pages handle a published model whose source run was deleted without error.
- [x] Wire `DELETE /api/training/runs/:id` in [training.ts](../../server/src/routes/training.ts).
- [x] Extend project deletion in [projects.ts](../../server/src/routes/projects.ts) so deleting a project also removes its run folders from `data/.scope/runs/` (project deletion already blocks while a run is active).
- [x] Add a Delete button and confirmation dialog in [HistoryPanel.tsx](../../client/src/components/history/HistoryPanel.tsx) showing disk space to be freed and noting that any published model in the library will stay.
- [x] Test: deleting a completed/failed/cancelled run removes row and folder, deleting an active run returns 409, published model remains loadable, deleting a project removes its run folders, path traversal in a run ID is rejected.

## 10.2 · Resume stopped or interrupted runs

- [x] Update [train_worker.py](../../vision/train_worker.py) to record `last` (`weights/last.pt` when present) in `status.json` after each epoch, and add a `--resume` mode that validates `last.pt` exists, resumes Ultralytics training (`resume=True`, `YOLO_OFFLINE=true`), and appends new epoch metrics without discarding prior metrics or logs.
- [x] Add `TrainingRuns.resume(runId)` in [TrainingRuns.ts](../../server/src/TrainingRuns.ts):
  - Allow only `cancelled`, `interrupted` or `failed` runs where `last.pt` exists, `epoch < epochs`, the dataset copy in the run folder is intact, and no other run is active or starting.
  - Validate that the Ultralytics/PyTorch environment can still open the checkpoint; reject with a clear message if inputs or checkpoint are missing.
  - Transition the run back to `running` and spawn `train_worker.py --resume <run folder>`.
- [x] Wire `POST /api/training/runs/:id/resume` in [training.ts](../../server/src/routes/training.ts) and add client API support in [api.ts](../../client/src/components/training/api.ts).
- [x] Add a "Resume run" button in [RunView.tsx](../../client/src/components/training/RunView.tsx) and [HistoryPanel.tsx](../../client/src/components/history/HistoryPanel.tsx) when `run.resumable` is true, showing completed vs remaining epochs before starting.
- [x] Test: simulated worker stops at epoch 2 of 4, resumes and completes at epoch 4 with continuous metrics (1..4); resuming a completed run or one without `last.pt` fails cleanly; resuming while another run is active returns 409.

## 10.3 · Device estimates on the Training tab

- [x] Read the merged compatibility verdict from [compat.ts](../../client/src/data/compat.ts) and [device.ts](../../client/src/store/device.ts) inside [TrainingForm.tsx](../../client/src/components/training/TrainingForm.tsx) for the selected base model.
- [x] Show a compact advisory banner when memory or runtime checks warn/fail (with a link to `/device`), making clear it is an estimate and never blocking the user from starting a run.

## Acceptance

1. Run a 4-epoch smoke test on demo data, cancel after epoch 1, verify `last.pt` exists and "Resume run" appears.
2. Resume the run, reload the page midway, confirm it finishes at epoch 4 with epochs 1–4 in History and produces a publishable `best.pt`.
3. Publish the model, then delete the run from History. Confirm `data/.scope/runs/<id>/` is gone while the published model still opens and runs inference.
4. Create a throwaway project with one finished run, delete the project, and verify no orphaned folder remains in `data/.scope/runs/`.
5. Update [FEATURES.md](../FEATURES.md), [KNOWN_ISSUES.md](../KNOWN_ISSUES.md) and [GuidePage.tsx](../../client/src/pages/GuidePage.tsx).

## Risks and decisions

- **Ultralytics resume quirks:** Ultralytics writes `args.yaml` inside the run's training directory and requires the exact same output path to resume cleanly. Keep the worker writing to a fixed subdirectory inside `runs/<id>/` and verify with a real 2-epoch cancel + resume smoke test in `.venv`.
- **Agent tools:** Do not expose `delete_training_run` to MCP agents (Plan 09 explicitly excludes deleting anything). Exposing `resume_training` at the `train` level can follow later if desired.

## Built (2026-12-28)

Where it differs from the plan above:

- The worker removes its dataset copy after every run, so a resume copies it again from the export and is refused if `manifest.json` changed.
- No `last` field in `status.json`: the server looks for `train/weights/last.pt` itself.
- Folders only go to the Trash. There is no permanent-removal fallback, matching models and `file_manager`. The command is `file_manager/run_files.py`.
- An epoch is now recorded as soon as its checkpoint is saved, so metrics and `last.pt` agree.

Checked: a real cancel and resume (CPU in the tests, Apple GPU through the server), publish then delete, project delete, and the History and Training screens in headless Chrome. Not checked: the delete dialog and the buttons by clicking, phone width, CUDA, Windows and Linux.

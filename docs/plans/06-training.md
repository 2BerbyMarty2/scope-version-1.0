# 06 · Training and run history

**Built**, apart from resuming a run and deleting runs. Requires a runnable detector from [04](04-models.md) and a validated snapshot from [05](05-datasets.md). [Training](../../client/src/pages/project/TrainingTab.tsx) and [History](../../client/src/pages/project/HistoryTab.tsx) give every job a durable record.

## 06.1 · Run one training job

- [x] Select a dataset version, compatible base weights, epochs, image size, batch size and available CPU or accelerator. Validate the snapshot, runtime, disk space and destination. Use Device estimates as guidance and report actual runtime errors.
- [x] Show the proposed configuration before an explicit start. Create a run ID and isolated output location. Record project, dataset, model revision, seed, parameters, runtime versions and timestamps.
- [x] Begin with one active local worker. Track queued, running, cancelling, cancelled, failed, interrupted and completed states. Stream bounded logs and epoch metrics. Reconnect the UI by run ID after reload.
- [x] Request a graceful stop on cancellation. Preserve valid checkpoints. Reconcile unfinished records after a server restart. Allow resume only with a compatible checkpoint and matching inputs.

Done 2026-12-28, except resume: a stopped run can only be started again. Device estimates are not shown on the Training tab. A run is a separate Python process (`vision/train_worker.py`) with its own folder in `data/.scope/runs/<id>/`, followed by `server/src/TrainingRuns.ts`; the `runs` table (database version 6) keeps what was asked for.

## 06.2 · Review and reuse results

- [x] Populate History with run status, duration and dataset version. Show loss, precision, recall and mAP when reported. Represent missing values explicitly.
- [x] Register successful weights and metadata through the model library. Keep the base model intact. Retry registration independently if publishing fails.
- [x] Compare runs on matching tasks, evaluation sets and metrics. Flag differences before displaying side-by-side results.

Done 2026-12-28. Publishing is in `TrainingRuns.publish`; only completed runs can be added. Only runs on the same dataset export can be compared.

## Acceptance

Test status transitions with a simulated worker first. Then explicitly launch a one-epoch smoke test on a tiny disposable dataset with local weights. Reload midway and check that only one job exists. Verify History opens its model for inference. Repeat with cancellation, a missing dependency and a worker failure. Confirm unsuccessful runs retain logs and never publish incomplete weights.

# 06 · Training and run history

**Draft.** Requires a runnable detector from [04](04-models.md) and a validated snapshot from [05](05-datasets.md). Replace [Training](../../client/src/pages/project/TrainingTab.tsx) and [History](../../client/src/pages/project/HistoryTab.tsx) together so every job has a durable record.

## 06.1 · Run one training job

- [ ] Select a dataset version, compatible base weights, epochs, image size, batch size and available CPU or accelerator. Validate the snapshot, runtime, disk space and destination. Use Device estimates as guidance and report actual runtime errors.
- [ ] Show the proposed configuration before an explicit start. Create a run ID and isolated output location. Record project, dataset, model revision, seed, parameters, runtime versions and timestamps.
- [ ] Begin with one active local worker. Track queued, running, cancelling, cancelled, failed, interrupted and completed states. Stream bounded logs and epoch metrics. Reconnect the UI by run ID after reload.
- [ ] Request a graceful stop on cancellation. Preserve valid checkpoints. Reconcile unfinished records after a server restart. Allow resume only with a compatible checkpoint and matching inputs.

## 06.2 · Review and reuse results

- [ ] Populate History with run status, duration and dataset version. Show loss, precision, recall and mAP when reported. Represent missing values explicitly.
- [ ] Register successful weights and metadata through the model library. Keep the base model intact. Retry registration independently if publishing fails.
- [ ] Compare runs on matching tasks, evaluation sets and metrics. Flag differences before displaying side-by-side results.

## Acceptance

Test status transitions with a simulated worker first. Then explicitly launch a one-epoch smoke test on a tiny disposable dataset with local weights. Reload midway and check that only one job exists. Verify History opens its model for inference. Repeat with cancellation, a missing dependency and a worker failure. Confirm unsuccessful runs retain logs and never publish incomplete weights.

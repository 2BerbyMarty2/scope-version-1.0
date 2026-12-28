# Proposed roadmap

## Milestone 1 · Reopen labeled photos

**Mostly built.** Opening images, saving boxes and recovering them work. Durable folder access, zoom and the full acceptance check remain.

Finish [local file access](plans/01-project-images.md) and [annotation storage](plans/02-annotation.md). Open two different photos, draw different boxes on each, restart the app and recover both sets of labels. Verify the source photos are unchanged.

## Milestone 2 · Build a reusable dataset

**Mostly built.** Export, recipes and moved boxes work. See the [handoff](../HANDOFF.md) for the gaps.

Use [dataset export](plans/05-datasets.md) to produce a reproducible training and validation split from original images. Add [preprocessing](plans/03-preprocessing.md) once transformed pixels and labels can be checked together.

## Milestone 3 · Train and evaluate a model

Use [model management](plans/04-models.md) to verify one detector on a real picture. Then [train and record a run](plans/06-training.md) on an exported dataset. Reopen the output model and compare predictions on the same held-out images.

## Milestone 4 · Review project progress

[Persist graphs and complete the dashboard](plans/07-graph-dashboard.md). Project storage now exists, so graph storage can begin at any time. Run comparisons require saved history.

## Alongside · Move the backend out of Vite

The [project restructure](plans/08-project-restructure.md) adds a standalone server and shared schemas. Its first two parts are best done before model downloads and training, which are long-running jobs. The [handoff](../HANDOFF.md) suggests a way to train without waiting for it.

## Later · Connect an agent

[Agent access](plans/09-agent-access.md) lets an agent app on this computer read project progress and start training through the local server. Its read-only part can begin at any time.

See the [implementation checklist and dependencies](plans/README.md) for sequencing and [feature inventory](FEATURES.md) for current capabilities. These milestones are proposals without committed delivery dates.

# Proposed roadmap

## Milestone 1 · Reopen labeled photos

**Built.** Opening images, saving and recovering boxes, remembered folders and zoom work. The full acceptance check remains.

Finish [local file access](plans/01-project-images.md) and [annotation storage](plans/02-annotation.md). Open two different photos, draw different boxes on each, restart the app and recover both sets of labels. Verify the source photos are unchanged.

## Milestone 2 · Build a reusable dataset

**Mostly built.** Export, recipes and moved boxes work. See the [handoff](../HANDOFF.md) for the gaps.

Use [dataset export](plans/05-datasets.md) to produce a reproducible training and validation split from original images. Add [preprocessing](plans/03-preprocessing.md) once transformed pixels and labels can be checked together.

## Milestone 3 · Train and evaluate a model

**Built.** Not yet checked on real data.

Use [model management](plans/04-models.md) to verify one detector on a real picture. Then [train and record a run](plans/06-training.md) on an exported dataset. Reopen the output model and compare predictions on the same held-out images.

## Milestone 4 · Review project progress

**Built.**

[Persist graphs and complete the dashboard](plans/07-graph-dashboard.md).

## Alongside · Restructure the project

**Built.** The [project restructure](plans/08-project-restructure.md) added a standalone server, one install from the root and shared contracts, and sorted the client's components into folders.

## Later · Connect an agent

[Agent access](plans/09-agent-access.md) lets an agent app on this computer read project progress and start training through the local server. **Built**, not yet tried from Claude Code or Claude Desktop.

See the [implementation checklist and dependencies](plans/README.md) for sequencing and [feature inventory](FEATURES.md) for current capabilities. These milestones are proposals without committed delivery dates.

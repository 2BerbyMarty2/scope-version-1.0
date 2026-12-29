# Roadmap

[Plans 01–12](plans/README.md) are implemented. The [feature inventory](FEATURES.md) describes current capabilities. [Plan 16](plans/16-verification-and-polish.md) and the [session notes](memory/sessions/2026-12-29.md) distinguish completed checks from outstanding ones.

## Implemented milestones

| Workflow | Verification and limits |
| --- | --- |
| [Open photos](plans/01-project-images.md) and [recover labels](plans/02-annotation.md) | Real-photo checks passed for restart recovery, empty reviews, unchanged originals and replacement warnings. |
| [Preprocess](plans/03-preprocessing.md) and [export datasets](plans/05-datasets.md) | Exports with and without a recipe and repeatable splits passed on 199 images. The native folder picker and Show in folder still need testing. |
| [Try a detector](plans/04-models.md), [train and compare runs](plans/06-training.md) | Real-data training, publishing and held-out comparisons passed. CUDA, memory exhaustion and sleep recovery remain open. |
| [Review project progress](plans/07-graph-dashboard.md) | Overview shows progress and Graph saves diagrams. Graph execution is proposed. |
| [Run the standalone server](plans/08-project-restructure.md) and [connect an agent](plans/09-agent-access.md) | Headless Claude Code passed acceptance steps 1–6. Interactive Claude Code and Claude Desktop remain unverified. |

Extensions include [training resume and deletion](plans/10-training-lifecycle.md), [folder selection and backups](plans/11-directory-workflows-and-backups.md), and [background exports and additional formats](plans/12-background-exports-and-formats.md).

## Proposed work

- [Project workflows, visible tabs and named outputs](plans/18-project-workflows.md)
- [Project-owned data, Kaggle browsing and portable backups](plans/17-managed-project-data.md)
- [Polygons and segmentation](plans/13-polygons-and-segmentation.md)
- [Batch inference, video and model evaluation](plans/14-batch-inference-video-and-models.md)
- [Executable graph flows](plans/15-graph-execution.md)

Windows and Linux verification also remains open. No delivery dates are committed.

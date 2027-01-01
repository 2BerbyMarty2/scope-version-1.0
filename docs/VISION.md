# Vision — S.C.O.P.E.

**Version:** 1.0 · **Updated:** 2026-12-31

> **S.C.O.P.E.** (*Smart Custom Object Project Environment*) is a local-first workbench for taking real-world images from raw folders all the way to clean datasets, trained computer-vision models, and reproducible exports — without cloud lock-in, fragile glue scripts, or lost work.

---

## Why S.C.O.P.E. exists

Building a custom computer-vision model today usually means juggling half a dozen disconnected tools: a file browser to sort photos, a cloud labeling tool that charges per seat or uploads private images, ad-hoc Python scripts to resize and augment data, CLI commands to train weights, spreadsheets to compare runs, and manual ZIPs to ship datasets. When a filename changes or a folder moves, labels silently break.

S.C.O.P.E. brings the entire lifecycle into **one fast, calm, local application** where data, labels, preprocessing recipes, models, and training history stay connected and recoverable.

---

## Who it is for

- **Solo builders, researchers, and students** training custom detectors on laptops or local workstations.
- **Robotics, agriculture, hardware, and industrial teams** working with proprietary or sensitive imagery that cannot leave local storage.
- **Practitioners who want full ownership** of their datasets (YOLO, COCO, Pascal VOC) and model weights (`.pt`, ONNX) with zero vendor lock-in.

---

## Core principles

1. **Local-first and offline-ready**
   Everything — SQLite metadata, managed dataset copies, preprocessing recipes, training runs, and model weights — lives in a single portable workspace folder on your machine. Once imported, your project works completely offline even if original folders move or disappear.

2. **Non-destructive by default**
   Original files are never silently overwritten. Preprocessing recipes are versioned and applied non-destructively (with guards against double-processing). Renaming, moving, splitting, or merging datasets carries saved annotations along atomically, and deletions go to recoverable OS Trash.

3. **One cohesive loop, zero glue code**
   Importing data, organizing and deduplicating images, labeling, preprocessing, trying models, training, comparing runs, and exporting deliverables all speak the same data model. Every tab adapts to the project's workflow instead of forcing unnecessary steps.

4. **Honest about hardware and models**
   A local tool should respect your machine. S.C.O.P.E. checks device capabilities up front, benchmarks inference speed transparently, warns before a training run will overwhelm available memory, and clearly distinguishes what a model catalog entry supports today versus what is planned.

5. **Human-in-the-loop automation**
   Models and AI agents (via MCP) should eliminate tedious work — suggesting boxes, flagging duplicates, checking dataset readiness, and proposing exports — while keeping the human explicitly in control of every label, training run, and file written to disk.

---

## Future horizons

### Horizon 1 — Effortless data curation & assisted labeling
*Make preparing a clean dataset 5× faster than doing it by hand.*

- **Visual dataset curation:** Browse thumbnails, filter by review status or box count, deduplicate by content hash, move/copy/split subsets across datasets, and merge imports while preserving every annotation.
- **Whole-folder assisted labeling:** Run a local detector across an entire unreviewed dataset, sort images by confidence or disagreement, and review only what needs human attention.
- **Video & frame ingestion:** Sample frames from local videos directly into managed datasets with deduplication so near-identical frames don't pollute splits.
- **Dataset health diagnostics:** Surface class imbalance, tiny/degenerate boxes, unlabeled clusters, and split leakage before training starts.

### Horizon 2 — Beyond bounding boxes
*Grow from object detection into a complete local vision studio.*

- **Segmentation & classification:** Full polygon/mask annotation tools, segmentation dataset exports, and image-classification workflows alongside object detection.
- **Deep model evaluation:** Visual error analysis on held-out sets — confusion matrices, per-class precision/recall curves, false-positive/false-negative galleries, and side-by-side comparisons between two trained runs on the exact same images.
- **Broader model & export ecosystem:** Support newer architectures (e.g. YOLO26), PyTorch/torchvision runtimes beyond Ultralytics, and one-click deployment exports (ONNX, CoreML, TensorRT) for edge devices.

### Horizon 3 — Reproducible visual pipelines & agent collaboration
*Turn projects into living, repeatable experiments.*

- **Executable Graph flows:** Go beyond static diagrams — connect dataset nodes, preprocessing recipes, training configs, evaluation checks, and export targets in the Graph tab and run the pipeline end-to-end with full lineage tracking.
- **Experiment lineage:** Know with certainty which dataset version, recipe revision, and base weights produced any model in your library, and reproduce or diff any past run.
- **Safe agentic workflows:** Expand MCP integration so coding and research agents can audit dataset quality, suggest preprocessing improvements, draft training plans, and summarize run comparisons while respecting workspace boundaries.

### Horizon 4 — Cross-platform portability & optional scale
*Stay local-first while scaling when a project outgrows one laptop.*

- **True cross-platform parity:** First-class verification across macOS, Linux, and Windows, with self-contained `.scope-project.zip` archives that move cleanly between machines.
- **Optional remote compute:** Keep the workspace, UI, and data local while optionally dispatching heavy training runs to a user-owned GPU machine or cluster and pulling the resulting weights and metrics straight back into History.

---

## What S.C.O.P.E. is not (non-goals)

- **Not a cloud-locked SaaS platform:** Your data should never require an account, subscription, or third-party upload to open, label, train, or export.
- **Not a black-box AutoML service:** Every dataset export, recipe step, hyperparameter, and trained weight file remains transparent, inspectable, and usable outside S.C.O.P.E.
- **Not a generic OS file manager:** File operations exist strictly to curate and protect ML datasets and their annotations, not to replace Finder or Explorer.

---

## Related docs

- [Feature status](FEATURES.md) — what is built and working today.
- [Roadmap](ROADMAP.md) — active milestones and proposed engineering plans.
- [Architecture](ARCHITECTURE.md) — how the client, Fastify server, SQLite workspace, and Python workers fit together.
- [Ideas to explore](IDEAS.md) — small experiments to validate before turning into plans.

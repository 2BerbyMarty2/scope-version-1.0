# Handoff: what is left to build

Written 2026-12-28. Update this file before you stop: tick what is done, and note decisions and anything unverified.

The detailed checklists live in [docs/plans](docs/plans/README.md). This file sets the order, how to split the work between subagents, and what the plans don't say.

## Goal

Finish the path from labeled photos to a trained model: try a model on an image, train on an exported dataset, then review the runs. The steps before that already work.

| Works today | Where |
| --- | --- |
| Labeling real images, with autosave | [AnnotationTab.tsx](client/src/pages/project/AnnotationTab.tsx) |
| Preprocessing through Python, saved recipes, boxes that follow the steps | [ImagePreview.ts](server/src/ImagePreview.ts), [labels.py](vision/labels.py) |
| YOLO dataset export and the list of earlier exports | [DatasetExport.ts](server/src/DatasetExport.ts), [dataset_export](dataset_export/README.md) |

## Before you start

1. **The v2 baseline is commit `30563dd`** (not pushed). Task 1 is commit `5f96cd8`. Task 2 is on top, not committed; ask the user before committing. Don't use `git stash`, `git checkout` or `git clean`, which can destroy that work.
2. **The user's own app may be running on port 5173 with their real database** (`data/.scope/projects.sqlite`). It restarts when server files change, so a half-written migration would run on real data. Ask the user to stop it before you change the tables. Use a separate database and port for your own checks (see [Testing in the browser](#testing-in-the-browser)).
3. Read [CLAUDE.md](CLAUDE.md), then only the plan for the task at hand.

## Tasks, in order

### 1. Try a model on one image ([plan 04.1](docs/plans/04-models.md))

- [x] Run `leaf-detection-v1` on an open project image and show its boxes with a confidence filter. Saved labels must not change.
- [x] Let the user accept a suggestion into their labels, after matching the model's class to a project class.
- [x] Remove the fake 42% download in [models.ts](client/src/data/models.ts).

Done. It follows the preview: [project_predict.py](vision/project_predict.py), [ModelInference.ts](server/src/ModelInference.ts), the `predict` route and [components/suggest](client/src/components/suggest). Weights are found by model id on the server.

The original notes: a Python module that reads the image through `file_manager.project_images`, a runner in `server/src/`, and a route in [project-images.ts](client/vite/project-images.ts). Take the model by its id and find the weights on the server. Never accept a path from the page, because loading a `.pt` file can run code.

### 2. Train on an exported dataset ([plan 06.1](docs/plans/06-training.md))

- [x] Choose an export (`ProjectRepository.exports`, only those with `present: true`), base weights, epochs, image size, batch size and device.
- [x] Show the settings, then start only when the user presses Start. One run at a time.
- [x] Show progress, metrics and logs. Support cancel, and find the run again after a page reload or server restart.

Done, as a separate process: [train_worker.py](vision/train_worker.py), [TrainingRuns.ts](server/src/TrainingRuns.ts), [training.ts](client/vite/training.ts) and [components/training](client/src/components/training). Resume is not built.

For task 3: run folders are `data/.scope/runs/<id>/` (`status.json`, `train/weights/best.pt`, `manifest.json`), and `runs.list(projectId)` already returns state and metrics per epoch. Cancelled runs can have a `best.pt` too.

### 3. Run history ([plan 06.2](docs/plans/06-training.md))

- [ ] Fill the History tab: status, duration, dataset version, metrics.
- [ ] Add finished weights to the model library as a trained model (`models/<id>/model.json` with `kind: "trained"` and `basedOn`).
- [ ] Compare runs that used the same dataset.

### 4. Annotation editor ([plan 02](docs/plans/02-annotation.md))

Independent of tasks 1 to 3, except that task 1 also edits `AnnotationTab.tsx`.

- [ ] Zoom and pan, then the same zoom in the Preprocess view ([plan 03](docs/plans/03-preprocessing.md)).
- [ ] Undo and redo, for the current image only.
- [ ] Rename a class and keep its id.

### 5. Smaller gaps

- [ ] Remember confirmed folders, so the picker isn't needed each time ([plan 01.2](docs/plans/01-project-images.md)). This widens access to the user's files, so agree on how they revoke it first.
- [ ] Open the image from a problem listed in the export form ([plan 05](docs/plans/05-datasets.md)).
- [ ] Add a dataset folder that was moved or exported earlier.
- [ ] Preprocess a whole folder without exporting a dataset ([plan 03](docs/plans/03-preprocessing.md)).

### 6. Later

- [ ] Save graphs and build the Overview dashboard ([plan 07](docs/plans/07-graph-dashboard.md)).
- [ ] Real model downloads ([plan 04.2](docs/plans/04-models.md)).
- [ ] Move the server out of Vite and regroup folders ([plan 08](docs/plans/08-project-restructure.md)). It touches nearly every file, so do it alone, never beside other work. Its Python step must also include `dataset_export/`.

## Decisions for the user

- Whether to keep `models/yolo11n/yolo11n.pt` (5.4 MB, downloaded 2026-12-28 from the Ultralytics v8.3.0 release) in git.

## Working with subagents

Use subagents for the building. The main session plans, owns the shared files, checks the results and talks to the user.

**Per task**

1. If the code is unfamiliar, send one read-only `Explore` agent and ask for the files, functions and line numbers that matter.
2. Settle the contract yourself: the request, the reply, the table and the Python command's input and output. Write the shared types in `client/src/data/` first.
3. Run up to three `general-purpose` agents at once, each with its own files:

   | Agent | Task 1 | Task 2 |
   | --- | --- | --- |
   | Python | New inference module and its tests | New training worker and its tests |
   | Server | New runner in `server/src/` and its test | New run manager in `server/src/` and its test |
   | Client | New components for suggestions | New components for the Training tab |

4. Connect the pieces yourself, then run all the checks.
5. Send a fresh agent the changed files to review for bugs. Don't tell it what you expect. Check its findings before acting on them.

**Only the main session edits these**, because several tasks need them: `server/src/ProjectRepository.ts`, `client/vite/*.ts`, `client/src/pages/project/*.tsx`, `CLAUDE.md`, `HANDOFF.md` and `docs/`.

**Put this in every subagent's brief**

- The goal, the contract, the exact files it may change, and the files to read first.
- Other agents are working in the same folder. Change only your files. Don't commit, stash, switch branches or use a worktree.
- Don't touch `data/`, port 5173 or the user's image folders. Use temporary folders.
- Don't download anything. Set `YOLO_OFFLINE=true` when importing Ultralytics.
- Run your own tests. Report what changed, what you ran with its result, and what is unverified.

Do small jobs yourself. Tasks 3 and 5 mostly don't need several agents. Never run two migrations at once.

## Facts worth knowing

- **Machine:** Apple silicon with MPS, no CUDA. The `.venv` has Ultralytics 8.4.56 and PyTorch 2.12.0.
- **Database:** version 6. For a new table, raise `SCHEMA_VERSION`, add an `if (version < N)` block and extend the migration test. A backup is made by itself.
- **Local only:** each route checks that the request comes from the app's own page, and changes also check `Origin`. Folders are reached through grants from the native picker. Keep both.
- **Python calls:** `runImageModule` in [ProjectImages.ts](server/src/ProjectImages.ts) handles input, cancelling and progress lines on stderr. Python replies with `status` and `value` or `message`.
- **Node runs the server files directly**, so no enums or parameter properties, and relative imports in `server/` end in `.ts`.
- **Style:** dark theme tokens only. Write a short note in the in-app Guide when behavior changes.

## Not verified yet

- Try a model: the Cancel button, a real leaf photo (the check used a street photo and a blank image), 16-bit images with a model, and the CUDA path.
- Training: only tiny datasets on Apple GPU and CPU. Not on the user's data, a long run, CUDA, running out of memory, or across computer sleep.
- The real folder picker with the export form, and the real "Show in folder" button. Browser checks used stand-ins.
- Export on the user's own images, and on large sets. The largest test had 38 images.
- Anything on Windows or Linux.

## Checks

From `client/`: `corepack pnpm typecheck` and `corepack pnpm build`. From the repo root:

```bash
node --test server/test/*.test.ts
```

```bash
for m in vision file_manager dataset_export computer_diagnostics; do .venv/bin/python -m unittest discover -s $m/tests -t .; done
```

On 2026-12-28 these passed: 96 server tests, 139 for `vision`, 71 for `file_manager`, 6 for `dataset_export` and 141 for `computer_diagnostics`.

### Testing in the browser

The native picker can't be clicked by an agent, so use a stand-in Python and a throwaway database. In a temporary folder `$T`, with `$R` as the repo root:

1. Create an executable `$T/root/.venv/bin/python`. It confirms any folder and passes everything else to the real one:

   ```sh
   #!/bin/sh
   if [ "$3" = choose ]; then printf '{"status":"ok","value":"%s"}' "$4"; exit 0; fi
   if [ "$3" = reveal ]; then printf '{"status":"ok","value":null}'; exit 0; fi
   cd "$R" && exec "$R/.venv/bin/python" "$@"
   ```

2. Create `$T/ui.config.mts` that loads `$R/client/vite.config`, removes the plugins named `scope-project-images` and `scope-project-storage`, and adds `projectImageRoutes('$T/root', '$T/ui.sqlite')` and `projectRoutes('$T/ui.sqlite')`. Set `root` to `$R/client`, a `cacheDir` in `$T`, port 5197 and `strictPort`.
3. From `client/`, run `node_modules/.bin/vite --config $T/ui.config.mts`. Use resolved paths (`/private/tmp`, not `/tmp`), or the folder check refuses them.
4. Stop the server and close the tab afterwards.

Write real paths in place of `$R` and `$T` in both files.

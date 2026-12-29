# Handoff: what is left to build

Written 2026-12-28. Update this file before you stop: tick what is done, and note decisions and anything unverified.

The detailed checklists live in [docs/plans](docs/plans/README.md). This file sets the order, how to split the work between subagents, and what the plans don't say.

## Goal

The labeling, export, training and history workflow is built. See [plans 13–16](docs/plans/README.md) for proposed extensions and the [remaining checks](#not-verified-yet).

| Works today | Where |
| --- | --- |
| Labeling real images, with autosave | [AnnotationTab.tsx](client/src/pages/project/AnnotationTab.tsx) |
| Preprocessing through Python, saved recipes, boxes that follow the steps | [ImagePreview.ts](server/src/ImagePreview.ts), [labels.py](vision/labels.py) |
| YOLO, COCO JSON and Pascal VOC export and the list of earlier exports | [DatasetExport.ts](server/src/DatasetExport.ts), [dataset_export](dataset_export/README.md) |

## Before you start

1. **The v2 baseline is commit `30563dd`**. Task 1 is commit `5f96cd8`. Task 2 is `09ca5d0`. Task 3 is `3c2bc5b`. Task 4 is `32955bd`. Task 5 is committed on top of it. Don't use `git stash`, `git checkout` or `git clean`, which can destroy that work.
2. **The user's own app may be running on port 5173 with their real database** (`data/.scope/projects.sqlite`). Server changes take effect on restart, when migrations can run on real data. Ask the user to stop it before you change the tables. Use a separate database and port for your own checks (see [Testing in the browser](#testing-in-the-browser)).
3. Read [AGENTS.md](AGENTS.md), then only the plan for the task at hand.

## Tasks, in order

### 1. Try a model on one image ([plan 04.1](docs/plans/04-models.md))

- [x] Run `leaf-detection-v1` on an open project image and show its boxes with a confidence filter. Saved labels must not change.
- [x] Let the user accept a suggestion into their labels, after matching the model's class to a project class.
- [x] Remove the fake 42% download in [models.ts](client/src/data/models.ts).

Done. It follows the preview: [project_predict.py](vision/project_predict.py), [ModelInference.ts](server/src/ModelInference.ts), the `predict` route and [components/suggest](client/src/components/suggest). Weights are found by model id on the server.

The original notes: a Python module that reads the image through `file_manager.project_images`, a runner in `server/src/`, and a route in [project-images.ts](server/src/routes/project-images.ts). Take the model by its id and find the weights on the server. Never accept a path from the page, because loading a `.pt` file can run code.

### 2. Train on an exported dataset ([plan 06.1](docs/plans/06-training.md))

- [x] Choose an export (`ProjectRepository.exports`, only those with `present: true`), base weights, epochs, image size, batch size and device.
- [x] Show the settings, then start only when the user presses Start. One run at a time.
- [x] Show progress, metrics and logs. Support cancel, and find the run again after a page reload or server restart.

Done, as a separate process: [train_worker.py](vision/train_worker.py), [TrainingRuns.ts](server/src/TrainingRuns.ts), [training.ts](server/src/routes/training.ts) and [components/training](client/src/components/training). Resume was added by [plan 10](docs/plans/10-training-lifecycle.md), with run deletion.

### 3. Run history ([plan 06.2](docs/plans/06-training.md))

- [x] Fill the History tab: status, duration, dataset version, metrics.
- [x] Add finished weights to the model library as a trained model (`models/<id>/model.json` with `kind: "trained"` and `basedOn`).
- [x] Compare runs that used the same dataset.

Done: [components/history](client/src/components/history) and `publish` in [TrainingRuns.ts](server/src/TrainingRuns.ts). A published model is `models/<id>/` with the run id in its `model.json`.

### 4. Annotation editor ([plan 02](docs/plans/02-annotation.md))

Done: see [components/annotate](client/src/components/annotate).

- [x] Zoom and pan, then the same zoom in the Preprocess view ([plan 03](docs/plans/03-preprocessing.md)).
- [x] Undo and redo, for the current image only.
- [x] Rename a class and keep its id.

### 5. Smaller gaps

- [x] Remember confirmed folders, so the picker isn't needed each time ([plan 01.2](docs/plans/01-project-images.md)). Read-only; revoked with Forget, unassigning or deleting the project. Saving always asks the picker.
- [x] Open the image from a problem listed in the export form ([plan 05](docs/plans/05-datasets.md)).
- [x] Add a dataset folder that was moved or exported earlier.
- [x] Preprocess a whole folder without exporting a dataset ([plan 03](docs/plans/03-preprocessing.md)).

### 6. Later

- [x] Save graphs and build the Overview dashboard ([plan 07](docs/plans/07-graph-dashboard.md)).
- [x] Real model downloads ([plan 04.2](docs/plans/04-models.md)).
- [x] Move the server out of Vite ([plan 08.2](docs/plans/08-project-restructure.md)).
- [x] One install from the root, `shared/` for the contracts, and the loose components in folders ([plan 08](docs/plans/08-project-restructure.md), steps 1 to 3). The Python packages stay in the root.

### 7. Agent access, ([plan 09](docs/plans/09-agent-access.md))

- [x] 09.1: `AgentAccess.ts`, `/api/agent-access`, `/api/agent/*` read routes, `agentSchema.ts` and tests.
- [x] 09.2: the MCP program in `server/src/mcp/` with six read tools, tested by starting the real program.
- [x] 09.3: the Agent access section in Settings and the Connect an agent topic.
- [x] 09.4: start, cancel and publish tools at the Look and train level.

Built on 2026-12-28 (`539a628`). Decided: stdio, always through the running server, own key and routes, off by default. Ruled out: opening SQLite from the MCP program, faking the page's `Origin`, a "confirm" argument, and relying on MCP elicitation. Settings and the Guide topic (09.3) are built too: access is turned on in Settings, which shows the setup text. No table changes; `startedBy` is in the run's JSON record. Tried from headless Claude Code on 2026-12-29 (plan 16.2 below), not from Claude Desktop. Log redaction is best effort: ordinary replies hold no paths, but the log tail is a training library's free text.

Test on demo data ([DEVELOPMENT.md](docs/DEVELOPMENT.md#demo-data)): `createDemo(folder)` in [demo-data.ts](server/scripts/demo-data.ts) makes a separate root anywhere.

## Decisions for the user

Both earlier questions were decided on 2026-12-29 ([DECISIONS.md](docs/DECISIONS.md)): model folders other than `leaf-detection-v1` are ignored by git, and agent access stays as built.

## Working with subagents

Use subagents for the building. The main session plans, owns the shared files, checks the results and talks to the user.

**Per task**

1. If the code is unfamiliar, send one read-only `Explore` agent and ask for the files, functions and line numbers that matter.
2. Settle the contract yourself: the request, the reply, the table and the Python command's input and output. Write the shared types in `shared/src/` first.
3. Run up to three `general-purpose` agents at once, each with its own files:

   | Agent | Task 1 | Task 2 |
   | --- | --- | --- |
   | Python | New inference module and its tests | New training worker and its tests |
   | Server | New runner in `server/src/` and its test | New run manager in `server/src/` and its test |
   | Client | New components for suggestions | New components for the Training tab |

4. Connect the pieces yourself, then run all the checks.
5. Send a fresh agent the changed files to review for bugs. Don't tell it what you expect. Check its findings before acting on them.

**Only the main session edits these**, because several tasks need them: `server/src/ProjectRepository.ts`, `server/src/routes/*.ts`, `client/src/pages/project/*.tsx`, `AGENTS.md`, `HANDOFF.md` and `docs/`.

**Put this in every subagent's brief**

- The goal, the contract, the exact files it may change, and the files to read first.
- Other agents are working in the same folder. Change only your files. Don't commit, stash, switch branches or use a worktree.
- Don't touch `data/`, port 5173 or the user's image folders. Use temporary folders.
- Don't download anything. Set `YOLO_OFFLINE=true` when importing Ultralytics.
- Run your own tests. Report what changed, what you ran with its result, and what is unverified.

Do small jobs yourself. Tasks 3 and 5 mostly don't need several agents. Never run two migrations at once.

## Facts worth knowing

- **Machine:** Apple silicon with MPS, no CUDA. The `.venv` has Ultralytics 8.4.56 and PyTorch 2.12.0.
- **Database:** version 8. For a new table, raise `SCHEMA_VERSION`, add an `if (version < N)` block and extend the migration test. A backup is made by itself.
- **Local only:** browser API routes check the local host and request origin. Agent tools use separate key-protected routes that reject browser origins. Folders are reached through grants from the native picker. Keep both.
- **Python calls:** `runImageModule` in [ProjectImages.ts](server/src/ProjectImages.ts) handles input, cancelling and progress lines on stderr. Python replies with `status` and `value` or `message`.
- **Node runs the server files directly**, so no enums or parameter properties, and relative imports in `server/` end in `.ts`.
- **Style:** dark theme tokens only. Write a short note in the in-app Guide when behavior changes.

## Not verified yet

- Try a model: the CUDA path.
- Training: not on the user's data, a long run (30 epochs on 139 images is the largest), CUDA, running out of memory, or across computer sleep.
- The real folder picker with the export form, and the real "Show in folder" button. Browser checks used stand-ins.
- Export on the user's own images, or on sets much larger than 199 images.
- Anything on Windows or Linux.
- Agent access from Claude Desktop, or from an interactive Claude Code session added with `claude mcp add`.

## Checks

From the repo root (`corepack pnpm install` there covers `client/`, `server/` and `shared/`):

```bash
corepack pnpm build
```

```bash
corepack pnpm test
```

```bash
corepack pnpm lint
```

```bash
for m in vision file_manager dataset_export computer_diagnostics; do .venv/bin/python -m unittest discover -s $m/tests -t .; done
```

On 2026-12-28, after plan 08, these passed: 183 server tests, 146 for `vision`, 78 for `file_manager`, 6 for `dataset_export` and 141 for `computer_diagnostics`.

### Testing in the browser

The native picker can't be clicked by an agent, so use a stand-in Python and a throwaway database. In a temporary folder `$T`, with `$R` as the repo root:

1. Create an executable `$T/root/.venv/bin/python`. It confirms any folder and passes everything else to the real one:

   ```sh
   #!/bin/sh
   if [ "$3" = choose ] || [ "$3" = pick ] || [ "$3" = destination ]; then printf '{"status":"ok","value":"%s"}' "$4"; exit 0; fi
   if [ "$3" = reveal ]; then printf '{"status":"ok","value":null}'; exit 0; fi
   cd "$R" && exec "$R/.venv/bin/python" "$@"
   ```

2. In `$T/root`, make copies of `models/` and links to `model-info/`, the Python packages and `client/dist`. Nothing under it may point at the real `models/` or `data/`.
3. After `corepack pnpm build`, run `SCOPE_ROOT=$T/root SCOPE_PROJECT_DB=$T/ui.sqlite SCOPE_PORT=5197 node server/src/index.ts`. Use resolved paths (`/private/tmp`, not `/tmp`), or the folder check refuses them.
4. Stop the server and close the tab afterwards.

Replace `$R` in the wrapper with the absolute repository path. Set `T` in the shell to the absolute temporary directory before starting the server.

## Plan 16.1, real-data verification (run 2026-12-29)

- Three of the five [16.1](docs/plans/16-verification-and-polish.md) items passed on PlantDoc leaf photos: annotation and recovery, try a model, and training with publish and comparison. No bugs found. Numbers are in [the session notes](docs/memory/sessions/2026-12-29.md).
- Left open: the large export item (only the real folder picker and "Show in folder" are unchecked; needs a person or computer control) and the edge cases (CUDA, out of memory, sleep).
- The stand-in Python in [Testing in the browser](#testing-in-the-browser) must also answer `pick` and `destination`, not only `choose`, or a real dialog opens.

## Plan 16.4, repo hygiene (2026-12-29)

- Done: Vitest in `client/test/`, `corepack pnpm lint` (Biome, lint only), the weights rule in `.gitignore` and both decisions. Lazy loading was measured and dropped. Numbers are in [the session notes](docs/memory/sessions/2026-12-29.md).
- Checks then: 211 server tests, 31 client tests, 151 `vision`, 84 `file_manager`, 10 `dataset_export`, 141 `computer_diagnostics`.
- Open in plan 16: 16.1 (real folder picker, "Show in folder", edge cases), 16.2 and 16.3.

## Plan 16.2, agent access from Claude Code (2026-12-29)

- Acceptance steps 1 to 6 of [plan 09](docs/plans/09-agent-access.md) passed with headless Claude Code on demo data; details in [the session notes](docs/memory/sessions/2026-12-29.md).
- Left open: Claude Desktop, `claude mcp add` with an interactive session. The `cancel_training` description found wrong in this run is fixed.

## Plan 17, project data (started 2026-12-29)

- [17.1, the movable workspace](docs/plans/17-managed-project-data.md), is built (plan in `PLAN.md`): database version 9, `Workspace.ts`, `/api/workspace`, the workspace page. The dataset and file tables moved to 17.2 (version 10), and with them the project-scoped file routes.
- The real database was still version 8 when this was built; the next start upgrades it. Extra backup: `data/.scope/projects.sqlite.pre-plan17-20261229-092355.bak`.
- Not verified: the three macOS pickers, the upgrade on the real database, Windows and Linux.
- Next: 17.2.

# 08 · Project restructure

Rewritten 2026-12-28. 08.2 (the standalone server) is built. The rest is three small steps, not started: one install from the root, a `shared/` folder for the contracts, and the loose components sorted into folders. `client/`, `server/`, the Python packages, `model-info/` and `models/` stay where they are.

The three steps were tried in order on a scratch copy of the repository, without `models/` or `data/`. After each one the type check, the build and all 183 server tests passed.

## What is worth doing

| Part of the old plan | Benefit today | Cost and risk | Verdict |
| --- | --- | --- | --- |
| Root workspace (08.1) | One install and one lockfile instead of two, and commands that run from the root. Today the server doesn't start unless `client/` is installed too, because the schemas it imports find `zod` there. The two installs already hold different versions of it (4.6.5 and 4.6.7). | Small. A careless reinstall would also upgrade Vite and others (see step 1). | **Do** |
| Shared contracts (08.1) | 17 files describe requests, replies and saved files. 16 live in `client/` and one in `server/`. Each side imports from the other's source. | Medium: 128 of 223 TypeScript and script files change, nearly all only in their imports. | **Do** |
| Sort the loose components (part of 08.3) | 34 files sit directly in `client/src/components/`, beside 12 folders that are already grouped by feature. | Small: 69 files, only imports. | **Do** |
| `features/*` layout (rest of 08.3) | Little. Pages, stores and components are already easy to find, and the newer components have feature folders. | Nearly every client file moves again, and `CLAUDE.md` has to be rewritten. | Drop |
| `client/` → `apps/web/`, `server/` → `apps/server/` | None. There is one app and one server. | Breaks every agent app that was set up with the full path of `server/src/mcp/index.ts`, plus the demo, scripts and docs. | Drop |
| Python under `python/` (08.4) | A tidier root, nothing else. | 71 tracked files, the folder every Python command starts in, the demo's links and several tests. Details [below](#why-the-python-packages-stay). | Drop |
| One shared `commands.py` | About 60 repeated lines. | `file_manager` copied it on purpose, to stay independent of `computer_diagnostics`. | Drop |
| `model-info/` → `catalog/`, `icon/` → `assets/` | Nicer names. | `model-info` is named in 12 code and test files and linked by the demo. No code uses `icon/`. | Drop |
| One database handle, one local-only plugin | Little. The check is already one function in [http.ts](../../server/src/routes/http.ts), and `app.ts` refuses other hosts before any route. Five route files open the database, all in one process. | Changes behavior, not folders. Agent routes need different rules on purpose. | Drop |
| Lazy-loaded pages | Small. The script is 1,017 kB, but it comes from this computer. Splitting off Graph, Device and Annotation takes about 360 kB out of the first load. | One file, plus loading states. | Not here. Do it if starting feels slow. |
| TanStack Query, a typed fetch layer | A change in how the app works, not where files are. | Needs its own plan. | Not here |

## Target layout

```text
scope/
├── package.json            # new: dev, demo, build, typecheck, start, test
├── pnpm-workspace.yaml     # new: client, server, shared
├── pnpm-lock.yaml          # new: replaces the two lockfiles
├── shared/                 # new: @scope/shared, needs only zod
│   ├── package.json
│   └── src/                # 17 files
├── client/                 # stays
│   └── src/
│       ├── components/
│       │   ├── ui/         # new: 5 files
│       │   ├── models/     # new: 13 files
│       │   ├── projects/   # new: 10 files
│       │   ├── device/     # new: 5 files
│       │   └── …           # annotate/, graph/, training/ and the others stay
│       ├── data/           # 6 files left: models, modelFolders, compat, osProfiles, lastModel, agentSetup
│       └── …               # pages/, store/, hooks/, device/, benchmark/ stay
├── server/                 # stays, so the MCP path stays; gains src/sampleProjects.ts
├── vision/  file_manager/  dataset_export/  computer_diagnostics/
├── model-info/  icon/  models/
└── data/  docs/  .venv/
```

Rules from then on:

- `client/src` and `server/src` never import from each other. Both import from `@scope/shared`. Two development scripts may still cross: `client/vite.config.ts` reads the server's `config.ts`, and `demo.mjs` runs the server's demo script. Tests may import from both sides.
- `shared/` has no React, browser or Node code and no Tailwind classes, because Tailwind doesn't look for classes there.
- Don't name a source folder `build`, `dist`, `downloads`, `env`, `runs`, `parts`, `target` or `var`. `.gitignore` hides those at any depth, so the files would be missing from the commit without a warning.

## Before building

- [ ] Plan 09.3 and the rest of today's work are committed, and no other session is editing `client/` or `server/`.
- [ ] The app and the demo are stopped, and no training run is active. An install replaces the packages they are using.
- [ ] Agent apps that use S.C.O.P.E. are closed, for the same reason.
- [ ] Count the files again and update the move lists if 09.3 added or renamed any.
- [ ] Run all the [checks](#checks) once and note the results to compare with.

One commit per step, on `main`. Each step can be the last one.

## Step 1 · One install from the root

- [ ] Add the root `package.json` with `packageManager` set to `pnpm@10.11.0` and these scripts:

  | Script | Runs |
  | --- | --- |
  | `dev`, `demo` | `node client/scripts/dev.mjs`, `node client/scripts/demo.mjs` |
  | `build`, `typecheck` | the same script in `client/`, through `pnpm --filter scope-client` |
  | `start` | `node server/src/index.ts` |
  | `test` | `node --test server/test/*.test.ts` |

- [ ] Add `pnpm-workspace.yaml` listing `client` and `server`.
- [ ] Merge `client/pnpm-lock.yaml` and `server/pnpm-lock.yaml` into a root `pnpm-lock.yaml`, then remove both. **Don't let pnpm make a new one:** in the trial it tried to move Vite from 8.3.0 to 8.4.1. The merged file kept every version except `zod` 4.6.5, which became the server's 4.6.7.
- [ ] Set `zod` to `^4.6.7` in `client/package.json`.
- [ ] Run `corepack pnpm install --frozen-lockfile` from the root. It worked over the two existing installs in the trial.
- [ ] Update the install and run commands in `README.md`, `CLAUDE.md`, `HANDOFF.md`, `docs/DEVELOPMENT.md`, `docs/memory/MEMORY.md` and `server/README.md`.

The scripts in `client/` and `server/` stay, so `corepack pnpm dev` in `client/` still works and the app's own messages stay correct.

**Check:** all the [checks](#checks), and that `git diff` shows no version changes other than `zod`.

**Undo:** `git revert` the commit, then run `corepack pnpm install --frozen-lockfile` in `server/` and in `client/`. Tried on the copy: all tests passed again.

## Step 2 · Shared contracts

- [ ] Add `shared/package.json`: name `@scope/shared`, private, `"type": "module"`, `"exports": { "./*": "./src/*.ts" }`, dependency `zod`. Add `shared` to `pnpm-workspace.yaml`, and `"@scope/shared": "workspace:*"` to the client's and server's dependencies.
- [ ] Move these 18 files with `git mv`:

  | From | To |
  | --- | --- |
  | `client/src/data/`: `agentSchema`, `annotationSchema`, `batchSchema`, `datasetSchema`, `directories`, `graphSchema`, `manifestSchema`, `modelFilesSchema`, `predictionSchema`, `projectSchema`, `recipe`, `summarySchema`, `trainingSchema` (13 files) | `shared/src/`, same names |
  | `client/src/types.ts` | `shared/src/types.ts` |
  | `client/src/components/preprocess/types.ts` | `shared/src/preprocessSteps.ts` |
  | `client/src/device/diagnostics.ts` | `shared/src/diagnostics.ts` |
  | `server/src/types.ts` | `shared/src/systemInfo.ts` |
  | `client/src/data/sampleProjects.ts` | `server/src/sampleProjects.ts` (only the server uses it) |

- [ ] Rewrite the imports to `@scope/shared/<file>`. In the trial that changed 114 files: 83 in `client/src`, 18 in `server/src`, 12 tests and `demo-data.ts`. Imports inside `shared/` keep the `.ts` ending, because Node runs these files directly.
- [ ] Run `corepack pnpm install`. Only the new package may change in the lockfile. `tsconfig.json`, `tsconfig.node.json` and `vite.config.ts` need no change.
- [ ] Update the paths named in comments: `file_manager/paths.py`, `vision/project_predict.py`, `vision/train_worker.py`, and several files in `client/src`, `server/src` and `server/test`.
- [ ] Update the paths in `CLAUDE.md`, `HANDOFF.md`, `docs/DEVELOPMENT.md`, plans 03 and 09, and the READMEs of `server`, `vision`, `computer_diagnostics` and `model-info`. Add the import rule to `CLAUDE.md`.

**Check:** all the [checks](#checks), and that this prints nothing:

```bash
grep -rnE "from '(\.\./)+(client|server)/" client/src server/src
```

Also open Preprocess, Training and Device, edit a file in `shared/` with `dev` running, and see the page update. As now, server code needs a restart. The built CSS gets about 0.5 kB smaller. In the trial it lost only `grayscale`, `invert` and `top-5`, words Tailwind had mistaken for classes.

**Undo:** `git revert` the commit, then `corepack pnpm install --frozen-lockfile` from the root.

**Note:** from this step on, the server and the MCP program need the root install. After pulling this commit elsewhere, install before starting anything.

## Step 3 · Sort the loose components

- [ ] Move 33 files within `client/src/components/` with `git mv`:

  | To | Files |
  | --- | --- |
  | `ui/` | `ChipFilter`, `Dialog`, `ExternalLink`, `IconButton`, `icons` |
  | `models/` | `ImportWeights`, `KindFilter`, `ModelAction`, `ModelFilter`, `ModelNotice`, `modelNoticeStorage`, `ModelPicker`, `ModelRow`, `ModelsLink`, `ModelsList`, `ModelTypeBadge`, `SupportBadge`, `TrainedBadge` |
  | `projects/` | `AccessMenu`, `AssignDirectoriesDialog`, `AssignModelsDialog`, `DirectoryEditor`, `DirectoryMenu`, `ProjectCard`, `ProjectDirectories`, `ProjectFormDialog`, `ProjectModels`, `ProjectSidebar` |
  | `device/` | `CheckStatusIcon`, `DeviceReport`, `ModelCompatibility`, `MoreDetails`, `SystemDetails` |

- [ ] Delete `TabPlaceholder.tsx`, which nothing imports.
- [ ] Rewrite the imports (60 files in the trial, all in `client/src`).
- [ ] Update the component paths in `CLAUDE.md` (it names about 27 components) and the links in plans 01 and 04.

**Check:** all the [checks](#checks). The built CSS was identical before and after, and the script had the same size, so any difference needs a look.

**Undo:** `git revert` the commit. No install is needed.

## Checks

After every step, from the root:

```bash
corepack pnpm build
```

```bash
corepack pnpm test
```

```bash
for m in vision file_manager dataset_export computer_diagnostics; do .venv/bin/python -m unittest discover -s $m/tests -t .; done
```

Then:

1. Run the built server and `dev` on a temporary root, database and ports, never the real ones ([how](../../HANDOFF.md#testing-in-the-browser)). Look at Projects, one model, each project tab, Device and Settings, at desktop and phone width.
2. Check that a request with another `Host` still gets 403, and that Vite still refuses to serve the database file (403).
3. Make a demo in a temporary folder (`demo-data.test.ts` does this), and start the existing demo once without `--reset`.
4. Look for broken links in the Markdown files. The previous version of this page had the only four on 2026-12-28.

## What must not break

| What | Why it is safe | How to know |
| --- | --- | --- |
| `data/.scope/projects.sqlite` | Nothing in `data/` moves and there is no migration. `SCHEMA_VERSION` stays as it is. | `git diff` shows only the import lines in `ProjectRepository.ts`. The user's projects open after the last step. |
| `data/.scope/runs/` | Each run's `config.json` holds full paths to its weights and dataset. They stay valid as long as the repository and `data/` aren't moved or renamed. Neither is. | Earlier runs still show in History. |
| Exports and remembered folders | Stored as full paths to the user's own folders. | They still show as present. |
| `models/` and `model-info/` | Not moved. The server, the client, Vite and the demo find them by name. | The Models page shows the same list and downloads. |
| Local-only checks | No route logic changes. | `app.test.ts` and `agent.test.ts`. |
| Agent key and MCP path | `agent.json` stays beside the database and `server/src/mcp/index.ts` doesn't move, so agent apps don't need to be set up again. | `agent.test.ts` starts the real program. |
| The demo | The folders in `LINKED` in [demo-data.ts](../../server/scripts/demo-data.ts) don't move, so an existing demo keeps working. | Start it once without `--reset`. |
| `corepack pnpm dev` | `dev.mjs` and its paths stay. It works from the root and from `client/`. | Run both. |
| `.venv` | Not moved. Our packages aren't installed in it; Python finds them because commands start in the root. | The Python tests. |

## Why the Python packages stay

Moving them means changing all of this together:

- The start folder in `DiagnosticsRunner.ts`, `ProjectImages.ts` and `TrainingRuns.ts`, and the stand-in packages that `app.test.ts` and `agent.test.ts` create in a temporary root.
- `LINKED` in `demo-data.ts`. A demo made earlier isn't linked again, so its links would lead nowhere until `--reset`, which deletes its runs.
- Tests that find the root by counting folders up. Six `vision` tests look for weights in `models/` that way. They would be skipped, not fail, so the training and prediction checks would disappear unnoticed.

In return the root has three fewer folders. If it is wanted anyway, do it alone as a fourth step with all four packages: `vision` and `dataset_export` import each other, and both use `file_manager`. In the trial their own tests passed from `python/`, apart from the six skipped ones; the server was not tried that way.

## Risks

- **Step 2 conflicts with any other open work,** because it touches over half of the TypeScript files. Do it with nothing else in progress, and before 09.4, which changes `trainingSchema.ts`.
- **A missed path in a comment or document** doesn't fail any check. Search for the old paths after each step.
- **Not covered by the trial:** the pages in a browser, live reload of `shared/`, the tests that need the real `models/`, Windows and Linux.

## Decisions for the owner

1. **Scope:** build steps 1 to 3 and drop the rest? Recommended: yes. If only one matters, do steps 1 and 2, which fix a real dependency problem. Step 3 is tidiness.
2. **Keep the names `client/` and `server/`?** Recommended: yes. Renaming breaks agent setups and gains nothing.
3. **Leave the Python packages, `model-info/` and `icon/` where they are?** Recommended: yes.
4. **Delete the old `node_modules/` contents at the root?** They are left over from v1 (one TypeScript install) and ignored by git. Recommended: yes, just before step 1. The install also works if they stay.

## Done earlier

**08.2 · Standalone server** (2026-12-28), in place in `server/`. The handlers moved unchanged from Vite plugins into `server/src/routes/`, model folders come from `GET /api/model-folders`, and the catalog is still bundled into the app.

When the last step is done, also update [Architecture](../ARCHITECTURE.md), [Decisions](../DECISIONS.md) (its open question about this plan), the [roadmap](../ROADMAP.md), the [plan list](README.md) and the [handoff](../memory/MEMORY.md).

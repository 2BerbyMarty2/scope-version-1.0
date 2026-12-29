# Plan: 17.1, the movable workspace

Step 17.1 of [plan 17](docs/plans/17-managed-project-data.md). Written 2026-12-29 against commit `71bd1c8` (database version 8). Line numbers are from that commit. Nothing is built yet. The code was read, not run; assumptions to check are marked **check**.

## Goal

The database, runs and agent key already sit together in `data/.scope/`. 17.1 gives that folder an identity, remembers which folder is in use, and stops the server from quietly creating an empty database when the real one is gone.

**Done when**

- An existing installation starts as before: same folder, same projects, nothing moved or re-seeded. It gains `workspace.json`, an ID in the database (version 9, with the automatic `.v8-….bak`) and `.scope-workspace.json` in the repo root.
- If the folder or database is missing, mismatched, damaged or too new, no project route works, no database is created, and the app shows **Locate workspace**, **Restore backup** and **Create new workspace**.
- After the folder is moved, choosing it once is enough. Labels, runs, History and agent access work from the new place.
- Demo, tests and `SCOPE_PROJECT_DB` never read or write the normal installation's data or selection.
- Neither Vite nor the static server serves a file from a workspace, wherever it is.
- All checks pass, and the relocation cases below pass on disposable roots.

**Not in 17.1:** importing files (17.2), moving models or repairing old runs (17.3), moving a healthy workspace from Settings or complete backups (17.5).

## Approach

### 1. What a workspace is

| Case | Workspace root | Database | `runs/`, `agent.json` | Selection file |
| --- | --- | --- | --- | --- |
| Normal | saved selection, else `<root>/data/.scope` | `<workspace>/projects.sqlite` | in the workspace | `<root>/.scope-workspace.json` |
| `SCOPE_ROOT` set (demo, tests) | same rule under that root | same | same | under that root |
| `SCOPE_PROJECT_DB` is `…/projects.sqlite` | its folder | that file | beside it, as today | never read or written |
| `SCOPE_PROJECT_DB` has another name | `<database file>.workspace/` | that file | beside the file, as today | never read or written |

- `SCOPE_PROJECT_DB` always wins. The last row stops `data/.scope/scratch.sqlite` from putting managed files into the normal installation.
- In every row `runs/` and `agent.json` stay in `dirname(database)`, so [training.ts:16](server/src/routes/training.ts), [models.ts:22](server/src/routes/models.ts) and [AgentAccess.ts:13](server/src/AgentAccess.ts) keep working unchanged.
- `models/` stays at `<root>/models` (`config.modelsDir`) for every workspace until 17.3. Don't create `<workspace>/models` yet.
- The demo's root is inside the default workspace (`data/.scope/demo/`). It has its own selection file and workspace. Ignore `demo` when looking for traces of an old installation, and leave it out of 17.5 sizes and backups.

### 2. The three places the ID lives

```jsonc
// <workspace>/workspace.json, mode 0600
{ "kind": "scope-workspace", "schemaVersion": 1, "workspaceId": "<uuid>", "createdAt": "<ISO>" }
// <root>/.scope-workspace.json, mode 0600, ignored by git
{ "schemaVersion": 1, "workspaceId": "<uuid>", "path": "data/.scope" }
```

The third is the `workspace` table. The database is the authority, because its ID travels with `VACUUM INTO` backups. The selection's `path` is relative with `/` when inside the root, so moving the whole repo or demo works. Otherwise it is absolute.

Write order is database, then `workspace.json`, then selection, each file through a temporary file and rename. A crash in between is repaired at the next start.

### 3. What startup decides

`expected` = the ID in `workspace.json`, else the one in the selection.

| Found | Result |
| --- | --- |
| No database (absent, or 0 bytes / version 0 without tables), no selection, no traces | **Fresh**: create, seed the samples, write both files. As today. |
| No database, and a selection or any trace | `missing` |
| Database with an ID that equals every ID known | `ready`; rewrite an absent or damaged `workspace.json` |
| Database before version 9 (no ID) | **Adopt**: migrate, giving it `expected` or a new ID. Covers today's installation and an old `.bak` copied in by hand. |
| Database ID, `workspace.json` ID and selection ID disagree | `mismatched` |
| Selection file present but unreadable | `missing`. Never fall back to the default: the person may have chosen another folder. |
| Not SQLite, or it can't be read | `unreadable` |
| Database or manifest version above ours | `newer` |

**Traces**, in the workspace root: `workspace.json`, `runs/`, `projects/`, `agent.json`. Beside the database: `<name>.v*-*.bak`, `<name>-journal`, `<name>-wal`. For a `SCOPE_PROJECT_DB` that doesn't exist and has no traces, creating it stays correct (that is how disposable databases are made).

If the selection can't be written at a normal start, warn and carry on. If it can't be written during Locate, Restore or Create, fail and change nothing.

### 4. Server lifecycle

- The server always starts and listens. A problem is a state, not a crash.
- **Open storage only after both `listen` calls succeed** (or on the first request that needs it). Today the database opens lazily, so a second server that loses the port never touches it. Opening before `listen` would migrate the database under a running older app.
- While not ready, every `/api/*` request except `/api/workspace*`, `/api/model-folders`, `/api/system`, `/api/system/plan` and `/api/diagnostics*` gets `503 {error, code: "workspace"}`. The text is fixed and holds no path, since agents see it too.
- Before each storage request, `stat` the database and compare device and inode with those seen at opening. If it changed or is gone, close storage, decide again and answer 503. Without this, an open handle keeps writing to a deleted file.
- Routes open the database with `create: false`. Today any of 14 lazy `new ProjectRepository(path)` calls would create and seed an empty one.

### 5. Serving

- **Vite:** replace `allow: ['..']` with only what the page needs: `client/`, `shared/`, `model-info/` and the root `node_modules/`. A workspace chosen while Vite runs is then covered without Vite knowing its path. Keep the deny list as a second layer.
- **Static server:** refuse any file whose real path leaves the real `client/dist`. This also covers links into a workspace.
- **Choosing:** refuse a workspace inside the app folder unless it is under `<root>/data/`.

### Rejected

- **Remember the root in the user's OS config folder:** tests, demo and second clones would share it with the real installation.
- **Remember it in `data/`, or in browser storage:** moving `data/` would look like a fresh install; the server and MCP program can't read the browser.
- **ID only in `workspace.json`:** a stand-alone database backup could not be matched.
- **Exit when the workspace is missing:** the person could not use the app to fix it.
- **Pass a repository object into all routes:** a cleaner end state, but it changes every route and its tests for no gain here.
- **Make `create: false` the constructor default:** about 25 test and script call sites would change. The routes are where it matters.
- **Move the default workspace out of the repo:** moves real data, and the plan keeps `data/.scope/`.

## Database: 17.1 or 17.2

**Version 9 (17.1) adds only the workspace ID.** The dataset and file index becomes version 10, as the first step of 17.2. Nothing writes those tables until the importer exists, and an applied migration can't be edited, so a wrong guess would cost a second migration of real data. The contract is fixed here so that 17.1 doesn't block it.

```sql
-- version 9, in 17.1
CREATE TABLE workspace (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  id TEXT NOT NULL, created_at TEXT NOT NULL
);

-- version 10, in 17.2 (contract only)
CREATE TABLE datasets (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  folder TEXT UNIQUE NOT NULL,      -- relative to the workspace, made by the server
  status TEXT NOT NULL,             -- importing | ready | failed
  source TEXT NOT NULL,             -- JSON: kind, version, original location (informational)
  file_count INTEGER NOT NULL, total_bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL, ready_at TEXT
);
CREATE TABLE dataset_files (
  id TEXT PRIMARY KEY,
  dataset_id TEXT NOT NULL REFERENCES datasets(id) ON DELETE CASCADE,
  path TEXT NOT NULL,               -- relative to the dataset's files/, with "/"
  kind TEXT NOT NULL,               -- image | other
  size INTEGER NOT NULL, fingerprint TEXT NOT NULL,  -- SHA-256
  UNIQUE (dataset_id, path)
);
```

How 17.2 can use it without rewriting annotations:

- A managed dataset appears in `Project.directories` as `{ id: <dataset id>, path: "managed:<dataset id>", access: "read" }`. Labels are keyed by directory ID, path and name, so this key survives a workspace move, and default selection and graph links work as they are. One resolver turns it into a real path. `assignedPath` ([folderGrants.ts:5](server/src/folderGrants.ts)) must never receive it.
- Don't join a project ID into a path unchecked. Browser imports accept any text as an ID ([projectSchema.ts:19](shared/src/projectSchema.ts)); only bundles restrict it.
- Project-scoped file routes, refusing another project's files, and persisted import jobs belong to 17.2. The second checkbox of 17.1 and the route part of the fourth are therefore finished there.

Project bundles don't change: a workspace ID doesn't belong in a project file.

## Contracts: `shared/src/workspaceSchema.ts` (new)

```ts
export const WORKSPACE_VERSION = 1
export const workspaceManifest   // zod: kind, schemaVersion, workspaceId (uuid), createdAt
export const workspaceSelection  // zod: schemaVersion, workspaceId (uuid), path

export type WorkspaceProblem = 'missing' | 'mismatched' | 'unreadable' | 'newer'
export type WorkspaceStatus =
  | { state: 'ready'; path: string }
  | { state: WorkspaceProblem; path: string; message: string
      fromEnvironment: boolean   // SCOPE_PROJECT_DB decides: no Locate or Create
      defaultFree: boolean }     // <root>/data/.scope has no database and no traces

export interface WorkspaceCandidate {
  token: string; kind: 'locate' | 'restore'; path: string
  same: boolean | null           // null: no ID to compare (before version 9, or none expected)
  projects: number
  upgrades: boolean              // an older database, upgraded when opened
  target: 'here' | 'new' }       // restore only; locate is always 'here'

export const workspaceApply      // zod: { token, place?: 'default' | 'choose' }
export const workspaceCreate     // zod: { place: 'default' | 'choose' }
```

Validate the status and candidate replies with Zod on the client, as `AgentAccess.tsx` does.

| Request | Reply |
| --- | --- |
| `GET /api/workspace` | `WorkspaceStatus` |
| `POST /api/workspace/retry` | Decides again (for a drive plugged back in) → `WorkspaceStatus` |
| `POST /api/workspace/locate` | Folder picker → `WorkspaceCandidate` or `{cancelled: true}` |
| `POST /api/workspace/restore` | File picker → `WorkspaceCandidate` or `{cancelled: true}` |
| `POST /api/workspace/apply` | Uses the candidate → `WorkspaceStatus` or `{cancelled: true}` |
| `POST /api/workspace/create` | → `WorkspaceStatus` or `{cancelled: true}` |

All need `isOwnPage`; every POST also needs the matching `Origin`, checked as in [backup.ts:62-68](server/src/routes/backup.ts). The page never sends a path. One picker at a time (409). The four that change something answer 409 while the workspace is `ready`; 17.5 lifts that. Only the latest candidate is kept, in memory, and it is checked again on `apply`.

**Locate.** Use the picked folder if it holds `projects.sqlite`, else its `.scope/`, else its `data/.scope/`. The macOS picker hides `.scope`, so a person can often only pick the parent. Another workspace (`same: false`) opens only after the page confirms, showing its path and project count. Refuse a folder whose own database and manifest disagree. Changes nothing but the selection, then opens.

**Restore.** Accept a file that passes `PRAGMA quick_check`, has a `projects` table and a version from 1 to ours.

- `target` is `here` when the backup has no ID, nothing is expected, or its ID equals `expected`. Otherwise it is `new`, and `apply` needs a `place`.
- Copy with `VACUUM INTO` to `.restore-<uuid>.sqlite` in the target folder. Rename an existing database (and its journal) to `projects.sqlite.replaced-<time>.bak`, then rename the copy into place. On failure, rename the old one back. Never delete or overwrite.
- Say that the backup holds projects and labels, not run files or images.

**Create.** `default` is allowed only when `defaultFree`. `choose` picks a parent and makes `scope-workspace/` inside it with a non-recursive `mkdir` (409 if it exists). Seeds the samples like a new installation. The old folder is not touched.

## Steps

**0. Before editing.** Ask the user to stop the app (`lsof -nP -iTCP:5173 -iTCP:5174 -sTCP:LISTEN` shows whether it runs). It can reopen the real database with half-written code. Run the checks once for a baseline. Leave the uncommitted doc edits alone.

**1. Contract.** Add `shared/src/workspaceSchema.ts` as above.

**2. [config.ts](server/src/config.ts):5-27.** Add `workspaceRoot`, `workspaceFrom: 'default' | 'saved' | 'environment'` and `selectionFile` to `Config`. Add `readSelection(root)` (value, `'none'` or `'damaged'`) and `withWorkspace(config, folder)`. `loadConfig` applies the table in section 1; with a damaged selection it returns the default path and startup reports the problem. It only reads. Add `/.scope-workspace.json` to `.gitignore` beside line 163.

**3. [ProjectRepository.ts](server/src/ProjectRepository.ts).**

- Line 64: `SCHEMA_VERSION = 9`. After line 143: `if (version < 9)`, creating and filling `workspace`.
- Line 69: `constructor(file: string, options: { create?: boolean; workspaceId?: string } = {})`. Assign fields in the body (no parameter properties). With `create: false`, throw `ProjectError(503, …)` before line 70 if the file is absent or empty, and before line 81 if the version is 0.
- `workspaceId` is used only when version 9 is applied. Add a `workspaceId()` method.
- Close the handle if the constructor throws. Today it leaks.
- [project-repository.test.ts:155](server/test/project-repository.test.ts): add `DROP TABLE workspace;`, or the version 3 test fails on an existing table.

**4. `server/src/Workspace.ts` (new).** No HTTP here.

- `inspectDatabase(file)`: absent, empty, unreadable, or `{ version, id, projects }`. Check that the file exists first, since `DatabaseSync` creates it. Only run `SELECT`s, and always close.
- `openWorkspace(config)`: section 3's table. Returns `{ state: 'ready', id }` or a problem. Creates, adopts and repairs; opens and closes its own repository.
- `examineLocate`, `examineRestore`, `applyLocate`, `applyRestore`, `createWorkspace`, and `allowedPlace(config, folder)` for section 5's rule, using real paths on both sides.
- Paths go to the console and to `WorkspaceStatus` only, never into a `ProjectError`.

**5. Routes stop creating databases.** Pass `{ create: false }` at [projects.ts:45](server/src/routes/projects.ts), [backup.ts:38](server/src/routes/backup.ts), [training.ts:17](server/src/routes/training.ts), [models.ts:23](server/src/routes/models.ts), [agent.ts:43](server/src/routes/agent.ts) and [project-images.ts](server/src/routes/project-images.ts):90, 153, 172, 209, 244, 260, 276, 287, 378. In `project-images.ts`, use one local `db()` helper. The route tests read for this plan create their database before the first request (`pick-directory`, `export-jobs`, `agent`, `agent-export`). **Check** `project-bundle.test.ts`.

**6. Pickers, in [backup.py](file_manager/backup.py).** Beside `pick`, add `pick-workspace` (folder), `pick-place` (folder) and `pick-backup` (`files.pick_file`), each with its own title. Extend `file_manager/tests/test_backup.py`.

**7. [app.ts](server/src/app.ts) and `server/src/routes/workspace.ts` (new).**

- Move lines 25-40 into `storageRoutes(config)`, returning the project images, projects, backup, models, training and agent routes. Keep model folders and system info always on.
- Add a host holding the current config, status, storage routes and database `stat`, with `open()`, `replace(config)` (closes the old routes first) and `close()`. `buildApp` creates it unopened.
- Lines 48-59: keep the host check first, then always-on routes, then the gate, then storage routes. Unknown addresses still answer 404 when ready.
- Lines 71-78: replace the database check in `allowedPath` with the real-path rule. Keep the `.sqlite` pattern. A missing file must still give 404.
- Line 96: close the host. Lines 111-123: call `host.open()` after the second listener.
- [index.ts:22](server/src/index.ts): when there is a problem, also print its message and path, and "Open the app to choose what to do". Still send `listening`, or `dev.mjs` never starts Vite.

**8. Training after a move, [TrainingRuns.ts](server/src/TrainingRuns.ts).** `config.json` holds the absolute path of `base.pt`, and the checkpoint holds Ultralytics' absolute `save_dir`. A resume after a move would fail or write to the old folder.

- Add `movedSinceStart(folder)`: the real path of `config.json`'s `weights` is not this folder's `base.pt`.
- Use it in `resumable` (line 123) and at the start of `resume` (line 288), answering 409 "This run was made before the workspace moved, so it can't be resumed yet." 17.3 does the repair.
- History, logs, metrics and publishing already work from the current folder, because `status.best` is relative.

**9. Agents.**

- [mcp/index.ts:15,25](server/src/mcp/index.ts): call `loadConfig()` on each request for the key, so a workspace chosen later is found. The port can stay as read at the start.
- [agent.ts:261,392](server/src/routes/agent.ts): add `[config.workspaceRoot, '<workspace>']` to both redaction lists.
- `setupFor` needs no change: a saved selection is found from the root. A new workspace starts with agent access off.

**10. Demo, [demo-data.ts:61-62](server/scripts/demo-data.ts).** Load the config, call `openWorkspace(config)`, then open the repository with `create: false`. An existing demo is adopted at its next start. `--reset` already deletes the whole root, selection included.

**11. [vite.config.ts](client/vite.config.ts):10, 38-44.**

- `allow`: `repoPath('.')`, `repoPath('../shared')`, `repoPath('../model-info')`, `repoPath('../node_modules')`.
- Add to `deny`: `**/.scope-workspace.json`, `**/*.workspace/**`, and under the workspace root `workspace.json`, `agent.json`, `projects/**`, `runs/**`, `staging/**`. Don't deny the whole root: with `SCOPE_PROJECT_DB=<repo>/projects.sqlite` that is the repo.
- **Check** in the browser that the app, its logo and the model catalog load with an empty dependency cache.

**12. Client.**

- `client/src/store/workspace.ts` (new): `status`, `check()` and the actions. Any answer that isn't a valid status counts as unknown and shows the app as usual. The user's running Vite may serve this code against an older server that answers 404.
- [store/projects.ts:26](client/src/store/projects.ts): on a 503 with `code: 'workspace'`, call `check()`.
- [App.tsx:76-122](client/src/App.tsx): check on load and on focus. For a problem, show `client/src/pages/WorkspacePage.tsx` (new) in place of the error bar and routes. Show the normal app while unknown, so there is no flash.
- The page has a heading that takes focus, the message, the expected path, and the three actions, each with a line on what it does and doesn't change. Add **Try again**. Put Locate first when the folder is gone, and Restore first when only the database is gone. With `fromEnvironment`, name `SCOPE_PROJECT_DB` and hide Locate and Create.
- Confirm a candidate in the existing `Dialog`, with path, project count, "different workspace" and "will be upgraded" as they apply. After success, `window.location.reload()` clears every store.
- Use theme tokens and `styles.ts` only.

**13. Docs.** `AGENTS.md` line 57 (version 9), the backend and layout notes; `server/README.md`; `docs/ARCHITECTURE.md` (routes), `DEVELOPMENT.md` (overrides, selection file), `DECISIONS.md`, `KNOWN_ISSUES.md` (resume after a move), plan 17's checkboxes, `HANDOFF.md`, and a Guide note. Several hold uncommitted edits by someone else: add to them, don't revert. Then run the `simplify`, `code-review` and `verify` skills.

## Tests

Use `mkdtemp` roots with `realpath`, and never open the repo's `data/`. In every new test, pass `SCOPE_ROOT` explicitly.

**`server/test/workspace.test.ts` (new)**

1. Fresh root: samples seeded, three matching IDs. A second start changes nothing.
2. Version 8 database without files: same projects, one `.v8-*.bak`, both files written.
3. Database deleted while the selection, `runs/` or a `.bak` remains (each alone): `missing`, **and `projects.sqlite` still doesn't exist** after calls to every route group.
4. Whole folder gone: the same, and the folder is not recreated.
5. Relocated: move the folder outside the root, start, `missing`; locate it; labels, runs and the agent key work; restart still finds it. Repeat by picking the parent of `.scope`.
6. Whole root moved: starts without asking.
7. Mismatched: another workspace's database put in place. Repeat with `workspace.json` changed.
8. Damaged selection → `missing`; damaged manifest → repaired; text file as database → `unreadable`; version 99 → `newer`. No file is changed in the last two.
9. Old backup without an ID copied over a version 9 database: opens and gets the expected ID.
10. Restore: `here`, `new`, and over a damaged database, which is kept as `.replaced-*.bak`. A failure leaves the old file in place.
11. Create: default refused when it holds traces; an existing `scope-workspace/` gives 409.
12. Overrides: both naming rows; no selection file is read or written; `data/.scope/scratch.sqlite` puts nothing new in the normal workspace.
13. Refused places: inside `client/`, and through a link into it.

**Extend**

- `app.test.ts`: 503 with `code` and no path; the always-on routes answer; origin and host checks on `/api/workspace*`; database deleted while running → 503 and not recreated; a server that loses the port leaves a version 8 database at version 8; a link in `dist` into the workspace is refused.
- `project-repository.test.ts`: version 8 → 9 as in the `db-migration` skill; `create: false`; a backup keeps the ID.
- `run-lifecycle.test.ts`: a moved run isn't resumable and `resume` answers 409. `agent.test.ts`: MCP finds the key after a relocation; the 503 text holds no path. `demo-data.test.ts`: the demo has its own ID and selection.
- `client/test/viteServing.test.ts` (new): with Vite's `resolveConfig` and `isFileLoadingAllowed`, files in the default workspace, a custom one inside the repo, one outside, and the selection file are refused; `client/src` and `model-info` are allowed. **Check** that this works under Vitest. If not, use `curl` on `/@fs/<path>` against a Vite started with a disposable `SCOPE_ROOT`.

**Run**

```bash
corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test
corepack pnpm build
.venv/bin/python -m unittest discover -s file_manager/tests -t .
```

**In the browser.** Follow "Testing in the browser" in `HANDOFF.md` with a disposable root, and leave out `SCOPE_PROJECT_DB`, which would hide the selection. The stand-in Python must also answer the three new picker commands, or a real dialog opens. Stop the server, move the workspace, start, locate, and check labels and History. Repeat for a deleted database with Restore, and for Create. Check at phone width and by keyboard. The real macOS pickers need a person.

## Risks

- **First start on real data migrates it.** The `.v8-….bak` is automatic, and older code then refuses the database. Rehearse on a version 8 copy made by a test, not on the real file.
- **A copied workspace has the same ID.** Both copies are accepted, and work done in one doesn't reach the other. The confirmation shows the path and project count.
- **Synced folders and network drives** can damage SQLite or its locks. Say so on the page. Don't try to detect them.
- **Moving during training breaks the run**, since the worker uses absolute paths. 17.5 blocks moves; 17.1 can't stop a move made in Finder.
- **One `models/` for all workspaces.** Another workspace may name models that aren't there, and the check for used model IDs sees only the open one. 17.3 fixes this.
- **`agent.json` is a key inside a movable folder.** 17.5 backups must leave it out.
- **The narrower Vite `allow` list** could block a file no one noticed. The build isn't affected, only `dev`.
- Device and inode checks are untested on Windows, like the rest of the Windows paths.

## Questions for the user

1. **When may the real database be upgraded to version 9?** The app must be stopped while this is built, and the next start upgrades it. *Recommended: stop it before step 3, and make one extra backup from Settings first.*
2. **Can the dataset and file tables wait for the first step of 17.2?** Two 17.1 checkboxes would then be finished there. *Recommended: yes, for the reason under "Database".*
3. **May Locate open a different workspace after a clear confirmation?** The alternative is to accept only the one that went missing. *Recommended: yes, otherwise someone who lost the original can't open another copy or an older one.*
4. **Should Create add the two sample projects?** *Recommended: yes, the same as a new installation.*

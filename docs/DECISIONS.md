# Technical decisions

These choices are visible in the current implementation. Their tradeoffs explain what a future change must account for.

| Choice | Benefit | Consequence |
| --- | --- | --- |
| React and TypeScript with Vite | One development command serves the UI and local integrations. | The API and Python integrations require the local server. |
| Projects and annotations in one SQLite file, using Node’s built-in driver | Data survives restarts and is shared by every browser on the computer. No extra dependency. | Requires Node 24. Table changes need a migration. The server backs up the file first. |
| App preferences in browser storage | Preferences work without the server. | Each origin has its own preferences. |
| Key annotations by directory ID, path and filename, and check a content fingerprint | Same-named images stay separate and replaced files are detected. | Labels must be reconnected when a folder is moved, renamed or reassigned. |
| Reconnect detached labels automatically, by file identity when listing and by content when opening | Labels survive reassigned, moved and renamed folders without a manual step. | A copied folder shows progress only as its images are opened. |
| One annotation revision per project | Stale saves from another tab are rejected instead of overwriting. | Editing two images in two tabs can conflict because the project’s classes are shared. |
| Confirm each folder in the native picker before reading it | A path typed in the browser never grants access by itself. | A confirmed folder is remembered for reading; saving always asks the picker. |
| Keep catalog facts separate from model weights | Users can inspect a model before obtaining its weights. | The loader must reconcile catalog entries, local metadata and files. |
| Assign multiple models and directories to a project | One workspace can hold several workflows. | Tools must filter directories by access mode and check model support separately. |
| Run Python diagnostics through a Node adapter | The Device page can use OS and Python information unavailable in a browser. | The report format is a contract shared with the client. Keep the contract tests current. |
| One pnpm workspace with the contracts in `shared/` (2026-12-28, [plan 08](plans/08-project-restructure.md)) | One install and one lockfile. Neither side imports the other's source. | Install from the root. The old plan's `apps/`, `features/` and `python/` moves were dropped, because they would break agent setups and demos for little gain. No data was migrated. |
| An agent-started training run needs no click in the app (2026-12-28, [plan 09.4](plans/09-agent-access.md)) | The access level is the control, and only the person can choose Look and train. | An allowed agent can use the computer for hours without S.C.O.P.E. asking. |
| Git ignores model folders under `models/`; only `models/leaf-detection-v1/` is tracked, no Git LFS (2026-12-29, [plan 16.4](plans/16-verification-and-polish.md)) | Publishing, downloading and importing no longer grow the repository, and a clone never lists a model without its weights. | Published models and their `model.json` need their own backup. `models/yolo11n/yolo11n.pt` is no longer tracked but remains in git history. |
| Agent access stays as built: project and class names may go to cloud models once it is enabled, and the access level in Settings is the approval, with no click for each run (2026-12-29, confirmed by the user) | An agent can do a whole task without someone at the app. | Look only and Look and train are the only controls over what leaves the computer and what starts. |
| Biome lints; its formatter stays off (2026-12-29) | One small dependency, and the existing style is kept. | Formatting is by hand. Turning it on would rewrite about 10,000 of 28,000 lines. |
| No route-level code splitting (2026-12-29) | Every page opens at once after the first load. | The build still warns about one chunk of about 1,040 kB. |
| [Project bundles](../shared/src/projectBundleSchema.ts) for transfers | Move metadata, labels, recipe history and the graph between installations. Browsers using the same server already share projects. | Import requires fresh folder access. Copy images and weights separately. Runs and exports are summaries only. |
| A workspace has an ID kept in its database, in `workspace.json` and in `.scope-workspace.json` (2026-12-29) | A missing or swapped database is noticed instead of being replaced by an empty one, and a backup still says which workspace it came from. | Database version 9. `models/` is shared by all workspaces until plan 17.3. |

## Future decisions

Record the chosen approach, date, rationale and migration impact here when a decision is made. The [roadmap](ROADMAP.md) lists proposed sequencing.

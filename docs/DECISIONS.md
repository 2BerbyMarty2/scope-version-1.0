# Technical decisions

These choices are visible in the current implementation. Their tradeoffs explain what a future change must account for.

| Choice | Benefit | Consequence |
| --- | --- | --- |
| React and TypeScript with Vite | One development command serves the UI and local integrations. | Deploying static assets alone loses diagnostics. |
| Projects and annotations in one SQLite file, using Node’s built-in driver | Data survives restarts and is shared by every browser on the computer. No extra dependency. | Requires Node 24. Table changes need a migration. The server backs up the file first. |
| App preferences in browser storage | Preferences work without the server. | Each origin has its own preferences. |
| Key annotations by directory ID, path and filename, and check a content fingerprint | Same-named images stay separate and replaced files are detected. | Labels must be reconnected when a folder is moved, renamed or reassigned. |
| Reconnect detached labels automatically, by file identity when listing and by content when opening | Labels survive reassigned, moved and renamed folders without a manual step. | A copied folder shows progress only as its images are opened. |
| One annotation revision per project | Stale saves from another tab are rejected instead of overwriting. | Editing two images in two tabs can conflict because the project’s classes are shared. |
| Confirm each folder in the native picker before reading it | A path typed in the browser never grants access by itself. | Access must be confirmed again each time the editor opens. |
| Keep catalog facts separate from model weights | Users can inspect a model before obtaining its weights. | The loader must reconcile catalog entries, local metadata and files. |
| Assign multiple models and directories to a project | One workspace can hold several workflows. | Tools must filter directories by access mode and check model support separately. |
| Run Python diagnostics through a Node adapter | The Device page can use OS and Python information unavailable in a browser. | The report format is a contract shared with the client. Keep the contract tests current. |
| One pnpm workspace with the contracts in `shared/` (2026-12-28, [plan 08](plans/08-project-restructure.md)) | One install and one lockfile. Neither side imports the other's source. | Install from the root. The old plan's `apps/`, `features/` and `python/` moves were dropped, because they would break agent setups and demos for little gain. No data was migrated. |
| An agent-started training run needs no click in the app (2026-12-28, [plan 09.4](plans/09-agent-access.md)) | The access level is the control, and only the person can choose Look and train. | An allowed agent can use the computer for hours without S.C.O.P.E. asking. |

## Decisions still open

- How should project records move between browsers or machines?
- Should folder grants outlive the editor, and how are they revoked?

Record the chosen approach, date, rationale and migration impact here when a decision is made. The [roadmap](ROADMAP.md) lists proposed sequencing.

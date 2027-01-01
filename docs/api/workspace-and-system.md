# Workspace, System & Storage API

Covers workspace discovery/recovery, local device diagnostics, database snapshots, disk usage reporting, safe workspace relocation, and portable project archives.

---

## Workspace

- **Route handler:** [`server/src/routes/workspace.ts`](../../server/src/routes/workspace.ts)
- **Schemas:** [`shared/src/workspaceSchema.ts`](../../shared/src/workspaceSchema.ts)
- **Availability:** **Always available** (answered even when no workspace is open).
- **Security note:** The browser never sends paths; native OS pickers return opaque server-held tokens (`candidate.token`).

### `GET /api/workspace`
Returns the current `WorkspaceStatus`:
- Ready: `{ "state": "ready", "path": "/abs/path/to/.scope" }`
- Problem: `{ "state": "missing" | "mismatched" | "unreadable" | "newer", "path": "...", "message": "...", "fromEnvironment": false, "defaultFree": true }`

### `POST /api/workspace/retry`
Re-evaluates the configured workspace without opening a picker. Returns `200 WorkspaceStatus`.

### `POST /api/workspace/locate`
Opens the native folder picker to select an existing S.C.O.P.E. workspace.
- **Returns:** `200 WorkspaceCandidate` (`{ token, kind: "locate", path, same, projects, upgrades, target: "here" }`) or `{ "cancelled": true }`.
- **Errors:** `409` if workspace is already open, another picker is open, or `SCOPE_PROJECT_DB` pins the location.

### `POST /api/workspace/restore`
Opens the native file picker to inspect a `.sqlite` database backup.
- **Returns:** `200 WorkspaceCandidate` (`{ token, kind: "restore", path, same, projects, upgrades, target: "here" | "new" }`) or `{ "cancelled": true }`.

### `POST /api/workspace/apply`
Applies the most recent `locate` or `restore` candidate.
- **Body:** `{ "token": "<uuid>", "place": "default" | "choose" }` (`place` is optional; used when `target === "new"`).
- **Returns:** `200 WorkspaceStatus` or `{ "cancelled": true }`.
- **Errors:** `409` if the token is missing/stale or the workspace opened in another tab.

### `POST /api/workspace/create`
Creates a brand-new workspace in the default location (`data/.scope`) or a picked parent folder.
- **Body:** `{ "place": "default" | "choose" }`
- **Returns:** `200 WorkspaceStatus` or `{ "cancelled": true }`.
- **Errors:** `400` invalid place; `409` workspace already open, default location occupied, or `SCOPE_PROJECT_DB` set.

---

## System, Diagnostics & Backup

- **Route handlers:** [`server/src/routes/system-info.ts`](../../server/src/routes/system-info.ts), [`server/src/routes/backup.ts`](../../server/src/routes/backup.ts)
- **Schemas:** [`shared/src/systemInfo.ts`](../../shared/src/systemInfo.ts), [`shared/src/diagnostics.ts`](../../shared/src/diagnostics.ts)

| Method & Path | Query | Availability | Response | Notes |
| --- | --- | --- | --- | --- |
| `GET /api/system/plan` | — | Always | `200 SystemPlan` | Fixed read-only OS commands `SystemInspector` would run, without executing them. |
| `GET /api/system` | `?refresh=1` | Always | `200 SystemInfo` | CPU, memory, GPU/drivers, disk free space, Python/PyTorch runtime. Cached 30 s, single-flight. |
| `GET /api/diagnostics/plan` | — | Always | `200 DiagnosticsPlan` | Section plan from `python -m computer_diagnostics --plan`. |
| `GET /api/diagnostics` | `?part=quick\|slow&refresh=1` | Always | `200 DiagnosticsReport` | Runs `quick` (~1.5 s) or `slow` (~2 s+) sections. Cached 30 s per part. Never passes `--cameras` or `--private`. `400` if `part` is invalid. |
| `GET /api/diagnostics/speed` | — | Always | `200` speed benchmark | Times YOLO11n on CPU/GPU (~10 s). Single-flight, never cached. |
| `POST /api/system/backup-db` | — | Workspace | `200 { path: string \| null }` | Opens native folder picker and writes `scope-backup-YYYYMMDD-HHMMSS.sqlite` via `VACUUM INTO` (`path: null` if cancelled). `409` if picker busy or file already exists. |

---

## Storage Management & Portable Archives

- **Route handler:** [`server/src/routes/storage.ts`](../../server/src/routes/storage.ts)
- **Service:** [`server/src/StorageService.ts`](../../server/src/StorageService.ts)
- **Schemas:** [`shared/src/storageSchema.ts`](../../shared/src/storageSchema.ts)
- **Availability:** Requires open workspace.

### `GET /api/storage/summary`
Returns `200 StorageUsageSummary`:
```json
{
  "workspaceRoot": "/abs/path/data/.scope",
  "workspaceFrom": "default",
  "freeBytes": 120000000000,
  "databaseBytes": 524288,
  "runsBytes": 0,
  "totalWorkspaceBytes": 10485760,
  "projects": [
    {
      "id": "proj-1",
      "name": "Leaf Inspection",
      "datasetCount": 2,
      "datasetsBytes": 8388608,
      "exportsBytes": 1048576,
      "processedBytes": 0,
      "runsBytes": 0,
      "totalBytes": 9437184
    }
  ]
}
```

### `POST /api/storage/move-workspace`
Relocates the entire workspace folder safely.
- Rejects with `409` if any project has an active training run, import job, or export job, or if `SCOPE_PROJECT_DB` controls the path.
- Opens the native folder picker, snapshots SQLite, copies workspace files, verifies copied contents, updates `.scope-workspace.json`, and switches the active workspace.
- **Returns:** `200 { "cancelled": true }` or `200 { "path": "...", "previousPath": "...", "copiedFiles": 42 }`.

### `POST /api/projects/:projectId/portable-archive`
Packages a project's metadata bundle, annotations, recipes, graph, and all ready managed dataset files into a verified `.scope-project.zip` with a SHA-256 manifest.
- **Returns:** `200 PortableExportReply`:
  `{ archiveId, downloadName, totalBytes, datasetCount, fileCount, linkedDirectoriesOmitted }`

### `GET /api/projects/portable-archive/:archiveId/download`
Streams the built `.scope-project.zip` (`Content-Type: application/zip`, `Content-Disposition: attachment`).
- **Errors:** `404` if the archive expired or was cleaned up.

### `POST /api/projects/import-portable-archive`
Uploads a `.scope-project.zip` as the raw request body (up to **10 GiB**), verifies zip safety and every file's SHA-256 checksum against the manifest, and restores the project and its managed datasets under fresh IDs.
- **Returns:** `200 PortableRestoreReply`:
  `{ projectId, projectName, datasetsRestored, filesRestored, linkedDirectoriesOmitted }`
- **Errors:** `400` corrupt/invalid archive or checksum mismatch; `413` exceeds 10 GiB.

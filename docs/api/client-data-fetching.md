# Client Data Fetching

How the React SPA in [`client/src/`](../../client/src/) talks to `/api/*`. The client uses native browser `fetch()` with small domain helpers, Zustand stores for shared app state, and feature hooks for polling, folder grants, and cancellable requests (TanStack Query is planned but not installed).

## High-Level Data Flow

```mermaid
flowchart LR
  UI["React Pages & Components"]
  Stores["Zustand Stores\n(workspace, projects, downloads)"]
  Hooks["Feature Hooks & Helpers\n(useExportJob, useManagedDatasets,\nuseTrainingRuns, useProcessedImage, ...)"]
  Browser["Direct Browser Loads\n(img src, a href download, File upload)"]
  Vite["Vite Dev Proxy (:5173)\n/api → :5174"]
  Server["Fastify + Node Routes (:5174)"]
  Data["SQLite · Workspace Disk · Python · Kaggle"]

  UI --> Stores
  UI --> Hooks
  UI --> Browser
  Stores -->|"fetch('/api/...')"| Vite
  Hooks -->|"fetch('/api/...') + AbortSignal / poll"| Vite
  Browser -->|"GET /image, /thumbnail, /download\nPOST raw File"| Vite
  Vite --> Server
  Server --> Data
```

## Core Fetch Layer (`client/src/api/`)

All client API calls go through a single shared [`apiFetch`](../../client/src/api/client.ts) helper that validates `Content-Type: application/json`, normalizes `{ error }` into typed `ApiError` instances, forwards `AbortSignal`, and automatically triggers workspace recovery (`useWorkspaceStore.getState().check()`) whenever *any* endpoint returns `503 { code: "workspace" }`.

| Module | File | Base path | Key behavior |
| --- | --- | --- | --- |
| Core client | [`client/src/api/client.ts`](../../client/src/api/client.ts) | any | `apiFetch<T>()`, `ApiError`, `onWorkspaceUnavailable()` registration (avoids circular store imports). |
| Workspace | [`client/src/api/workspace.ts`](../../client/src/api/workspace.ts) | `/api/workspace` | Used by [`useWorkspaceStore`](../../client/src/store/workspace.ts); skips recursive workspace check. |
| Projects & archives | [`client/src/api/projects.ts`](../../client/src/api/projects.ts) | `/api/projects` | `projectRequest<T>()` and streaming `importPortableArchive(file)`; reused by datasets, recipes, exports list, and graph hooks. |
| Datasets & Kaggle | [`client/src/api/datasets.ts`](../../client/src/api/datasets.ts) | `/api/kaggle` | `kaggleRequest<T>()` with `AbortSignal` so newer searches cancel in-flight upstream queries. |
| Images & grants | [`client/src/api/images.ts`](../../client/src/api/images.ts) | `/api/project-images` | `imageUrl()`, `requestProjectImage<T>()`, and `releaseGrant()` (`DELETE /grant` with `keepalive: true`). |
| Exports & proposals | [`client/src/api/exports.ts`](../../client/src/api/exports.ts) | `/api/exports` | `exportRequest<T>()`, `listExportJobs()`, `cancelExportJob()`, `listExportProposals()`, `dismissExportProposal()`. |
| Models | [`client/src/api/models.ts`](../../client/src/api/models.ts) | `/api/models`, `/api/model-folders` | `modelRequest<T>()` (allows `204`) and `fetchModelFolders(timeoutMs)`. |
| Training | [`client/src/api/training.ts`](../../client/src/api/training.ts) | `/api/training/runs` | `trainingApi<T>()` appending `?project=<id>` with `AbortSignal`. |
| Storage, backup & agent | [`client/src/api/storage.ts`](../../client/src/api/storage.ts) | `/api/storage`, `/api/system/backup-db`, `/api/agent-access` | `fetchStorageSummary()`, `moveWorkspaceRequest()`, `backUpDatabase()`, `fetchAgentAccess()`, `updateAgentAccess()`. |
| Device diagnostics | [`client/src/device/DeviceInspector.ts`](../../client/src/device/DeviceInspector.ts) | `/api/system`, `/api/diagnostics` | Injectable `fetcher` for tests, up to 120 s timeout for speed benchmark, and Zod validation (`parseDiagnostics`). |

## Fetching Patterns

### 1. App Startup & Workspace Recovery

On boot, the app checks workspace readiness, loads the project list, and scans local model folders in parallel. If the workspace disappears while the app is open, any `503 { code: "workspace" }` response redirects the user to `WorkspacePage`.

```mermaid
sequenceDiagram
  participant App as React App
  participant WS as useWorkspaceStore
  participant Proj as useProjectsStore
  participant API as Fastify /api

  App->>WS: check()
  WS->>API: GET /api/workspace
  API-->>WS: { state: "ready", path }
  App->>Proj: load()
  Proj->>API: GET /api/projects
  API-->>Proj: Project[]
  App->>API: GET /api/model-folders (10 s timeout)
  API-->>App: ModelFolder[]

  Note over Proj,API: If workspace moves or breaks later
  Proj->>API: PATCH /api/projects/:id
  API-->>Proj: 503 { error, code: "workspace" }
  Proj->>WS: check() → shows WorkspacePage
```

### 2. Grant-Based Image Loading & Optimistic Annotation Saves

The browser never reads disk paths directly. Managed datasets (`dataset:<id>`) and remembered folders are reopened via `POST /api/project-images/restore`; unremembered folders require `POST /api/project-images/choose` (native picker). When a component unmounts, it releases its grant with `keepalive: true`.

```mermaid
sequenceDiagram
  participant List as ProjectImageList / AnnotationTab
  participant API as /api/project-images

  List->>API: POST /restore?project=P&directory=D
  API-->>List: { grant: "<uuid>" } (or {} → fallback to POST /choose)
  List->>API: GET /list?grant=G&offset=0&project=P&directory=D
  API-->>List: { images, total, reviewed, ... }
  List->>API: <img src="/api/project-images/thumbnail?grant=G&name=...">
  List->>API: GET /annotations?grant=G&name=...&project=P&directory=D
  API-->>List: { revision: 4, fingerprint, classes, boxes, reviewed }
  List->>API: PUT /annotations?grant=G&name=... { revision: 4, fingerprint, ... }
  API-->>List: 200 { revision: 5 } (or 409 if changed elsewhere)
  Note over List,API: On folder switch or unmount
  List->>API: DELETE /grant?grant=G (keepalive: true)
```

### 3. Cancellable Live Previews & Searches

Preprocessing previews ([`useProcessedImage.ts`](../../client/src/components/preprocess/useProcessedImage.ts)) and Kaggle searches ([`KaggleBrowser.tsx`](../../client/src/components/data/KaggleBrowser.tsx)) create a fresh `AbortController` per change and abort the previous one in the `useEffect` cleanup. Because the server listens to `res.once('close')`, aborting the browser `fetch` immediately kills the in-flight Python preview process or upstream Kaggle request.

### 4. Poll-While-Active Background Jobs

Long-running operations return `202 Accepted` with a job record and are polled only while active:

| Feature | Hook / Store | Poll interval | Stops polling when |
| --- | --- | --- | --- |
| Model downloads | [`useDownloadsStore`](../../client/src/store/downloads.ts) | `1000 ms` (`4000 ms` on error) | No download is `queued`, `downloading`, or `verifying` |
| Dataset exports, folder runs & deliveries | [`useExportJob`](../../client/src/components/export/useExportJob.ts) | `500 ms` | State leaves `running` / `cancelling` |
| Managed dataset imports & derivations | [`DataTab.tsx`](../../client/src/pages/project/DataTab.tsx) | `800 ms` | No import job is `running` / `cancelling` |
| Training runs | [`useTrainingRuns.ts`](../../client/src/components/training/useTrainingRuns.ts) | Active poll interval | No run is `queued`, `running`, or `cancelling` |
| Overview active-jobs banner | [`ActiveJobsCard.tsx`](../../client/src/components/projects/ActiveJobsCard.tsx) | Active poll interval | All project export/import/training jobs settle |

### 5. Direct Binary Downloads & Streaming Uploads

- **ZIP downloads** use native browser links (`<a href="/api/exports/deliveries/:zipId/download">` and `<a href="/api/projects/portable-archive/:archiveId/download">`) so large files stream straight to disk without buffering in JS memory.
- **Portable archive imports** ([`ImportProjectFile.tsx`](../../client/src/components/projects/ImportProjectFile.tsx)) pass the browser `File` object directly as the `fetch` `body` (`POST /api/projects/import-portable-archive`), streaming up to 10 GiB to the server.

## Page-to-API Map

| Page / Tab | Primary client modules | Endpoints called |
| --- | --- | --- |
| **Workspace recovery** | [`WorkspacePage.tsx`](../../client/src/pages/WorkspacePage.tsx), [`workspace.ts`](../../client/src/store/workspace.ts) | `GET /api/workspace`, `POST /api/workspace/{retry,locate,restore,apply,create}` |
| **Projects list** | [`ProjectsPage.tsx`](../../client/src/pages/ProjectsPage.tsx), [`projects.ts`](../../client/src/store/projects.ts), [`ImportProjectFile.tsx`](../../client/src/components/projects/ImportProjectFile.tsx) | `GET/POST/PATCH/DELETE /api/projects`, `POST /api/projects/import`, `POST /api/projects/import-bundle`, `POST /api/projects/import-portable-archive` |
| **Project → Overview** | [`OverviewTab.tsx`](../../client/src/pages/project/OverviewTab.tsx), [`Dashboard.tsx`](../../client/src/components/dashboard/Dashboard.tsx), [`ActiveJobsCard.tsx`](../../client/src/components/projects/ActiveJobsCard.tsx), [`ExportProposalBanner.tsx`](../../client/src/components/export/ExportProposalBanner.tsx) | `GET /api/project-images/summary`, `GET /api/projects/:id/exports`, `GET /api/exports/jobs`, `GET/DELETE /api/exports/proposals`, `GET /api/training/runs`, `GET /api/projects/:id/datasets` |
| **Project → Data** | [`DataTab.tsx`](../../client/src/pages/project/DataTab.tsx), [`LocalImportDialog.tsx`](../../client/src/components/data/LocalImportDialog.tsx), [`KaggleBrowser.tsx`](../../client/src/components/data/KaggleBrowser.tsx), [`YoloLabelImportDialog.tsx`](../../client/src/components/data/YoloLabelImportDialog.tsx), [`DatasetFilesPanel.tsx`](../../client/src/components/data/DatasetFilesPanel.tsx) | `/api/projects/:id/datasets*`, `/api/kaggle/*`, `GET /api/projects/:id/recipes` |
| **Project → Annotation & Preprocess** | [`AnnotationTab.tsx`](../../client/src/pages/project/AnnotationTab.tsx), [`ProjectImageList.tsx`](../../client/src/components/annotate/ProjectImageList.tsx), [`useProcessedImage.ts`](../../client/src/components/preprocess/useProcessedImage.ts), [`RecipeBar.tsx`](../../client/src/components/preprocess/RecipeBar.tsx), [`useSuggestions.ts`](../../client/src/components/suggest/useSuggestions.ts) | `/api/project-images/{restore,choose,remembered,grant,list,thumbnail,image,annotations,preview,predict}`, `/api/projects/:id/recipes*`, `POST /api/exports/folder-runs` |
| **Project → Output** | [`OutputTab.tsx`](../../client/src/pages/project/OutputTab.tsx), [`DeliveryExport.tsx`](../../client/src/components/export/DeliveryExport.tsx), [`DatasetExport.tsx`](../../client/src/components/export/DatasetExport.tsx), [`useExportJob.ts`](../../client/src/components/export/useExportJob.ts) | `POST /api/project-images/{choose-destination,dataset-check,delivery-preview,find-exports,reveal-export}`, `POST /api/exports/{jobs,deliveries}`, `GET /api/exports/deliveries/:zipId/download`, `GET /api/exports/jobs*` |
| **Project → Training & History** | [`TrainingTab.tsx`](../../client/src/pages/project/TrainingTab.tsx), [`HistoryTab.tsx`](../../client/src/pages/project/HistoryTab.tsx), [`useTrainingRuns.ts`](../../client/src/components/training/useTrainingRuns.ts) | `GET/POST/DELETE /api/training/runs*`, `POST /api/training/runs/:id/{resume,cancel,publish}` |
| **Project → Graph** | [`GraphTab.tsx`](../../client/src/pages/project/GraphTab.tsx), [`useSavedGraph.ts`](../../client/src/components/graph/useSavedGraph.ts) | `GET/PUT /api/projects/:id/graph` |
| **Project → Settings** | [`SettingsTab.tsx`](../../client/src/pages/project/SettingsTab.tsx), [`ExportProject.tsx`](../../client/src/components/projects/ExportProject.tsx) | `PATCH/DELETE /api/projects/:id`, `GET /api/projects/:id/bundle`, `POST /api/projects/:id/portable-archive`, `GET /api/projects/portable-archive/:archiveId/download` |
| **Models library** | [`ModelPage.tsx`](../../client/src/pages/ModelPage.tsx), [`modelFolders.ts`](../../client/src/data/modelFolders.ts), [`downloads.ts`](../../client/src/store/downloads.ts) | `GET /api/model-folders`, `/api/models/downloads*`, `/api/models/import*`, `PATCH/DELETE /api/models/:id`, `GET /api/models/:id/usage` |
| **Device** | [`DevicePage.tsx`](../../client/src/pages/DevicePage.tsx), [`DeviceInspector.ts`](../../client/src/device/DeviceInspector.ts) | `GET /api/system{,/plan}`, `GET /api/diagnostics{,/plan,/speed}` |
| **App Settings** | [`SettingsPage.tsx`](../../client/src/pages/SettingsPage.tsx), [`StoragePanel.tsx`](../../client/src/components/settings/StoragePanel.tsx), [`DatabaseBackup.tsx`](../../client/src/components/settings/DatabaseBackup.tsx), [`AgentAccess.tsx`](../../client/src/components/settings/AgentAccess.tsx) | `GET /api/storage/summary`, `POST /api/storage/move-workspace`, `POST /api/system/backup-db`, `GET/PUT /api/agent-access` |

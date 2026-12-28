# Architecture

S.C.O.P.E. v2 runs locally. A [Fastify server](../server/src/app.ts) on this computer serves the `/api` routes and the built React client; in development [Vite](../client/vite.config.ts) serves the client and proxies `/api` to it. The server is its own process (see [server](../server/README.md)); `pnpm dev` starts it together with Vite.

The request, reply and saved-file shapes both sides use live in `shared/src/`, the `@scope/shared` package. `client/src` and `server/src` import from it and never from each other. It holds no React, browser or Node code. One `corepack pnpm install` in the root covers all three.

## Agent access

An agent app starts [the MCP program](../server/src/mcp/index.ts) over stdio. It calls the running server's `/api/agent/*` routes (read-only unless the level is `train`, which also allows starting, cancelling and publishing training) with a key, and the server decides whether access is on and what is sent. Access is set in the app under Settings, and kept by the server, not the browser. See [server/README.md](../server/README.md#agent-access).

## Data paths

```text
React routes
  ├─ Projects → Zustand → local API → SQLite
  ├─ Annotation → component draft → local API → SQLite
  │                                          └─ ProjectImages → file_manager → image folders
  ├─ Preprocess → steps in component state (saved as recipes in SQLite) → local API → ImagePreview → vision
  ├─ Graph → component draft → local API → SQLite
  ├─ Models ← catalog JSON + local API model folder scan
  └─ Device ← browser readings + local HTTP requests
                                  ├─ SystemInspector → OS tools
                                  └─ DiagnosticsRunner → computer_diagnostics
```

### Projects and editors

[App.tsx](../client/src/App.tsx) defines the routes. The project shell at `/project/:projectId` provides the selected project to the Overview, Annotation, Training, Graph, History and Settings tabs.

The [project repository](../server/src/ProjectRepository.ts) seeds two sample projects when initializing SQLite. It stores project metadata, assignments and an optional default image directory. Changing or removing a directory clears its default if it loses read access. The [project store](../client/src/store/projects.ts) loads these records through the local API. Older browser records can be reviewed and imported from Projects.

The [settings store](../client/src/store/settings.ts) saves app preferences separately under `scope-settings` and listens for changes from other tabs. Restoring defaults only resets this store.

Directory records hold an ID, path and access mode. The Annotation editor uses the [local image routes](../server/src/routes/project-images.ts) to confirm a readable directory in the native picker. Those routes hold a temporary grant and call the [Python file manager](../file_manager/README.md) for lists, thumbnails and image bytes. Annotation saves use the confirmed folder, project and image identity to store boxes in SQLite. The server compares the image fingerprint and project annotation revision before committing a save. The Preprocess panel sends its steps to the [preview module](../server/src/ImagePreview.ts), which checks them against the panel’s own definitions and runs the [vision package](../vision/README.md) on the open image. Nothing is written to disk. A newer edit cancels the run before it.

| Request | Result |
| --- | --- |
| `GET`, `POST /api/projects` | List or create projects |
| `PATCH`, `DELETE /api/projects/<id>` | Change or delete a project. Deleting also removes its annotations, recipes and list of exports, but not exported files |
| `GET /api/projects/<id>/exports` | List the project's exported datasets and whether each folder is still there |
| `DELETE /api/projects/<id>/exports/<export>` | Forget an export. Its files stay |
| `POST /api/project-images/reveal-export` | Show a recorded export in Finder or Explorer |
| `GET`, `POST /api/projects/<id>/recipes` | List or create preprocessing recipes |
| `PATCH`, `DELETE /api/projects/<id>/recipes/<recipe>` | Rename a recipe, save new steps as its next version, or delete it |
| `POST /api/projects/import` | Import records from earlier browser storage |
| `POST /api/project-images/choose` | Confirm a folder in the native picker and create a grant |
| `DELETE /api/project-images/grant` | Release a grant |
| `GET /api/project-images/list`, `thumbnail` or `image` | Read from the granted folder |
| `POST /api/project-images/preview` | Run preprocessing steps on one image and return the picture and its moved boxes |
| `POST /api/project-images/dataset-check` | Count the images and classes ready to export, and list problems |
| `POST /api/project-images/dataset-export` | Write a dataset. Replies with one JSON object per line: progress, then the result |
| `GET`, `PUT /api/project-images/annotations` | Load or save one image's classes and boxes |

Annotations are keyed by project, directory ID, directory path and filename. Labels whose directory is no longer assigned under that ID and path are detached, not deleted. Listing a folder recognizes the same files on disk and moves detached labels to them, including labels for images renamed within the folder. Opening an image without labels copies detached ones when the content is identical, which covers folders copied or moved to another disk.

### Models

[The model loader](../client/src/data/models.ts) imports the [catalog](../model-info/README.md) and combines it with metadata from [`GET /api/model-folders`](../server/src/routes/model-folders.ts). A local `models/<id>/model.json` takes precedence for that ID. Zod checks metadata. The presence of a recognized weights file determines download status. The browser receives metadata without bundling the weights.

### Device checks

[The local middleware](../server/src/routes/system-info.ts) handles GET requests. A static copy of `dist/` alone cannot provide these endpoints or the project routes above.

| Request | Result |
| --- | --- |
| `/api/system/plan` | Commands the system inspector would run |
| `/api/system` | OS and runtime readings |
| `/api/diagnostics/plan` | Available Python report sections and their commands |
| `/api/diagnostics?part=quick` or `?part=slow` | Selected report sections |
| `/api/diagnostics/speed` | On-demand model timing |

The [device store](../client/src/store/device.ts) persists consent choices and the last benchmark under `scope-device`. [The merge logic](../client/src/device/merge.ts) takes available values from Python first, then Node, then the browser. A missing value can fall back independently of other readings.

Keep the local host and request-origin checks when moving these routes. Review [diagnostics privacy rules](../computer_diagnostics/README.md) before changing report fields.

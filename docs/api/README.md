# S.C.O.P.E. API Documentation

S.C.O.P.E. runs a local-only [Fastify server](../../server/src/app.ts) that exposes `/api/*` directly on Node's `IncomingMessage`/`ServerResponse` (ahead of Fastify's body parser, so streams, uploads, and aborts work directly) and serves the built React app from `client/dist/`.

- **Server URL:** `http://localhost:5174` (`SCOPE_PORT` overrides the port; binds to `127.0.0.1` and `::1`).
- **Dev proxy:** Vite runs on `http://localhost:5173` and proxies `/api` to `http://localhost:5174`.
- **Shared contracts:** Request and response shapes live in [`shared/src/`](../../shared/src/) (`@scope/shared/*`).

## Documentation structure

| Document | Covers |
| --- | --- |
| [Conventions & Security](conventions.md) | Host/Origin/Sec-Fetch-Site checks, Bearer auth, body size limits, workspace `503` gating, error shapes, concurrency |
| [Client Data Fetching](client-data-fetching.md) | How the React app fetches data: Zustand stores, hooks, polling, grants, `AbortController`, streaming, Mermaid flows, page-to-endpoint map |
| [Workspace & System](workspace-and-system.md) | `/api/workspace/*`, `/api/system/*`, `/api/diagnostics/*`, `/api/storage/*`, portable `.scope-project.zip` archives |
| [Projects, Recipes & Graph](projects.md) | `/api/projects/*` — CRUD, legacy import, JSON bundles, preprocessing recipes & revisions, recorded exports, graphs |
| [Managed Datasets & Kaggle](datasets-and-kaggle.md) | `/api/projects/:projectId/datasets/*`, YOLO label import, `/api/kaggle/*` search/inspect |
| [Images, Annotations & Exports](images-and-exports.md) | `/api/project-images/*` (grants, browsing, annotations, preview, inference) and `/api/exports/*` (jobs, deliveries, proposals) |
| [Models & Training](models-and-training.md) | `/api/model-folders`, `/api/models/*` (downloads, import, rename, Trash), `/api/training/runs/*` |
| [Agent & MCP Access](agent-mcp.md) | `/api/agent-access` UI control, `/api/agent/*` Bearer-token endpoints, redaction, and stdio MCP bridge |

## Server route map

```text
/api/
├─ workspace/*                 → server/src/routes/workspace.ts       (always available)
├─ system/*, diagnostics/*     → server/src/routes/system-info.ts     (always available)
├─ system/backup-db            → server/src/routes/backup.ts
├─ storage/*                   → server/src/routes/storage.ts
├─ projects/*/portable-archive → server/src/routes/storage.ts
├─ projects/*                  → server/src/routes/projects.ts
├─ projects/*/datasets/*       → server/src/routes/datasets.ts
├─ kaggle/*                    → server/src/routes/datasets.ts
├─ project-images/*            → server/src/routes/project-images.ts
├─ exports/*                   → server/src/routes/exports.ts
├─ model-folders               → server/src/routes/model-folders.ts   (always available)
├─ models/*                    → server/src/routes/models.ts
├─ training/runs/*             → server/src/routes/training.ts
└─ agent-access, agent/*       → server/src/routes/agent.ts
```

## Keeping docs current

When adding or changing an endpoint in `server/src/routes/` or a contract in `shared/src/`:

1. Update the matching domain reference in `docs/api/`.
2. Update [Client Data Fetching](client-data-fetching.md) if a new store, hook, or fetch pattern is introduced.
3. Update [Features](../FEATURES.md) and [Architecture](../ARCHITECTURE.md) if user-facing behavior or storage paths changed.

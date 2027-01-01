# API Conventions & Security

Shared HTTP behavior implemented in [`server/src/app.ts`](../../server/src/app.ts) and [`server/src/http/guards.ts`](../../server/src/http/guards.ts).

## Transport & Routing

- **Localhost binding:** The server binds to `127.0.0.1` and `::1` on `SCOPE_PORT` (default `5174`).
- **Node-level handlers:** Every `/api/*` request is dispatched to route handlers before Fastify sees it, avoiding framework body-size caps or buffered uploads.
- **Static fallback:** Non-`/api/*` requests are served by Fastify from `client/dist/` with SPA HTML fallback (`index.html`), blocking any `.sqlite*` file or symlink escaping `client/dist/`.
- **Cache policy:** All JSON and binary API responses set `Cache-Control: no-store`. Binary image and ZIP responses also set `X-Content-Type-Options: nosniff`.

## Security Controls

| Layer | Rule | Failure response |
| --- | --- | --- |
| **Host header** | `Host` (ignoring port) must be `localhost`, `127.0.0.1`, `[::1]`, or `::1` (blocks DNS rebinding). | `403 { "error": "Open the app on this computer." }` |
| **Browser same-page reads** | App routes check `Sec-Fetch-Site` is `same-origin`, `none`, or omitted (`isOwnPage`). Cross-site and same-site browser requests are refused. | `403` |
| **Browser mutations** | App `POST`, `PUT`, `PATCH`, and `DELETE` endpoints require `Origin` to match `http://<host>` or `https://<host>`. | `403` |
| **Agent routes (`/api/agent/*`)** | Refuse any request carrying `Origin` or `Sec-Fetch-Site` so web pages cannot call them even with a key. Require `Authorization: Bearer <key>` from `<workspace>/agent.json` and access level `look` or `train`. | `401` (bad/missing key) or `403` (browser header, level `off`, or `POST` at level `look`) |
| **Path safety** | Browser requests never pass arbitrary filesystem destinations for workspaces, backups, exports, or imports; native OS pickers return opaque server-side tokens or grants. | `400` / `403` / `409` |

## Workspace Gating

Routes are split into two tiers in [`server/src/app.ts`](../../server/src/app.ts):

1. **Always available** (answered even when no workspace is open or the workspace is mismatched):
   - `/api/workspace`, `/api/workspace/*`
   - `/api/model-folders`
   - `/api/system`, `/api/system/plan`
   - `/api/diagnostics`, `/api/diagnostics/*`
2. **Workspace-gated** (all other `/api/*` routes):
   - Before each request, [`WorkspaceHost.ts`](../../server/src/WorkspaceHost.ts) verifies the open workspace and SQLite file are still intact.
   - If the workspace is missing, mismatched, unreadable, or newer than this build, the server responds with:

```json
HTTP/1.1 503 Service Unavailable
Content-Type: application/json; charset=utf-8

{
  "error": "The workspace could not be opened.",
  "code": "workspace"
}
```

The React client watches for `503` with `code === "workspace"` and automatically switches to `WorkspacePage` (Locate, Restore, or Create).

## Content Types & Body Limits

| Scope | Required `Content-Type` | Max payload | Failure status |
| --- | --- | --- | --- |
| Standard JSON routes (`readJson`) | `application/json` | **2 MB** | `415` (wrong type), `413` (too large), `400` (invalid JSON) |
| `POST /api/projects/import-bundle` | `application/json` | **50 MB** (`MAX_BUNDLE_BYTES` + 1 KB) | `415`, `413`, `400` |
| `POST /api/projects/import-portable-archive` | Raw ZIP binary stream (`application/zip` or `application/octet-stream`) | **10 GiB** | `413` |

## Standard Error Format & Status Codes

All JSON error replies follow:

```json
{ "error": "Human-readable explanation." }
```

| Status | Common meaning in S.C.O.P.E. |
| --- | --- |
| `400` | Invalid JSON, Zod validation failure, bad query parameter, or out-of-bounds box coordinates. |
| `401` | Missing or invalid Bearer token on `/api/agent/*`. |
| `403` | Non-localhost host, cross-site/missing `Origin`, revoked/expired folder grant, or insufficient agent access level. |
| `404` | Missing route, deleted project/recipe/dataset/run, expired archive/ZIP download, or missing file on disk. |
| `405` | Unsupported HTTP method for the matched route. |
| `409` | Optimistic concurrency conflict (stale `revision` or image `fingerprint`), duplicate name, native picker already open, active training/import/export job blocking an action, or `SCOPE_PROJECT_DB` pinning the workspace. |
| `413` | Request body exceeded size limit. |
| `415` | Non-JSON `Content-Type` sent to a JSON endpoint. |
| `500` | Unexpected local server or disk error. |
| `502` | Unexpected/invalid reply from a Python helper (`file_manager`, `vision`, `dataset_export`). |
| `503` | Workspace unavailable (`{ error, code: "workspace" }`) or concurrency cap reached (too many image reads, previews, or inference already running). |

## Concurrency & Cancellation

- **Optimistic locking:** Annotations (`PUT /api/project-images/annotations`), recipe step edits (`PATCH /api/projects/:id/recipes/:recipeId`), and graph saves (`PUT /api/projects/:id/graph`) send the last seen `revision`; mismatches fail with `409`.
- **Client-disconnect abort:** Long-running read/preview endpoints (`preview`, `predict`, `dataset-check`, `delivery-preview`, Kaggle search/inspect, and agent `GET` checks) hook `res.once('close', ...)` to an `AbortController` so dropping a request terminates the underlying Python process or upstream fetch immediately.
- **Single-flight limits:**
  - Native OS pickers: 1 at a time (`409` if already open).
  - Model inference (`predict`): 1 at a time (`503` if busy).
  - Preprocessing previews (`preview`): max 4 concurrent (`503` if saturated).
  - Image/annotation reads: max 12 concurrent (`503` if saturated).
  - Export jobs (`/api/exports/*`): 1 active job at a time across projects (`409` if busy).
  - Training runs (`/api/training/runs`): 1 active run at a time across projects (`409` if busy).

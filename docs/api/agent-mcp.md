# Agent & MCP Access API

- **Route handler:** [`server/src/routes/agent.ts`](../../server/src/routes/agent.ts)
- **Auth & Redaction:** [`server/src/AgentAccess.ts`](../../server/src/AgentAccess.ts), [`server/src/redact.ts`](../../server/src/redact.ts)
- **MCP Server (stdio):** [`server/src/mcp/index.ts`](../../server/src/mcp/index.ts)
- **Schemas:** [`shared/src/agentSchema.ts`](../../shared/src/agentSchema.ts)
- **Availability:** Requires open workspace.

External agent clients (such as Claude Code or Claude Desktop) start `server/src/mcp/index.ts` over stdio, which reads `<workspace>/agent.json` and sends authenticated requests to `/api/agent/*`.

---

## App UI Control (`/api/agent-access`)

Accessible **only from the S.C.O.P.E. web UI** (`isOwnPage`; `PUT` also requires same-origin `Origin`). Never returns the secret key.

### `GET /api/agent-access`
Returns `200 AgentAccessReply`:
```json
{
  "level": "off",
  "setup": {
    "node": "/path/to/node",
    "program": "/path/to/server/src/mcp/index.ts",
    "env": {},
    "windows": false
  }
}
```

### `PUT /api/agent-access`
Updates the persisted access level in `<workspace>/agent.json`.
- **Body:** `{ "level": "off" | "look" | "train" }`
- **Returns:** `200 AgentAccessReply`
- **Errors:** `400` invalid level; `403` wrong origin.

---

## Agent Endpoints (`/api/agent/*`)

### Security & Redaction Guarantees
1. **Not callable by browsers:** Any request with an `Origin` or `Sec-Fetch-Site` header is rejected with `403`.
2. **Off by default:** Returns `403` whenever `level === "off"`.
3. **Bearer key required:** Must include `Authorization: Bearer <key>` matching `<workspace>/agent.json` (`401` otherwise).
4. **No full paths or raw filenames:** Responses are constructed field-by-field and omit full filesystem paths, project descriptions, and image filenames. Folder names are basenames only (home directory becomes `<home>`).
5. **Log & error redaction:** Training logs and error messages pass through [`redact.ts`](../../server/src/redact.ts) to replace workspace/app/run/dataset/home paths, username, and dataset image names with placeholders (`<workspace>`, `<run>`, `<dataset>`, `<home>`, etc.).

### Read Endpoints (`level: "look"` or `"train"`)

All `GET` endpoints abort underlying Python calls if the client disconnects.

| Method & Path | Query | Response | Notes |
| --- | --- | --- | --- |
| `GET /api/agent/projects` | `?search=` *(optional)* | `200 AgentProjectList` | Lists `{ id, name, tags, modelCount, folderCount, createdAt }` filtered by name or tag. |
| `GET /api/agent/projects/:id` | — | `200 AgentProject` | Folder basenames + readability counts, totals (`null` if uncountable), label/empty/box counts, class names, and assigned models. |
| `GET /api/agent/projects/:id/dataset-check` | — | `200 AgentDatasetCheck` | Read-only export readiness counts across remembered folders (never modifies DB or writes files). |
| `GET /api/agent/datasets` | `?project=<id>` *(optional)* | `200 AgentDatasetList` | Lists recorded exported datasets (all projects or one) with `images: { train, val, test }`, `classes`, `present`, `trainable`, and `reason`. |
| `GET /api/agent/models` | — | `200 AgentModelList` | Lists downloaded local models with `trainable` status and reason if not trainable. |
| `GET /api/agent/runs` | `?project=<id>` *(optional)* | `200 AgentRunList` | Lists training runs with `state`, `epoch`/`epochs`, `bestMap5095`, `publishedAs`, and `startedBy`. |
| `GET /api/agent/runs/:id` | `?project=<id>&log=1` | `200 AgentRun` | Single run metrics (`latestEpoch`, `bestEpoch`, redacted `error`); `?log=1` appends the last 40 redacted log lines. |

### Train Endpoints (`level: "train"` only)

Return `403` when `level === "look"`.

| Method & Path | Query / Body | Response | Notes |
| --- | --- | --- | --- |
| `POST /api/agent/projects/:id/export-proposals` | `exportProposalRequest` (`format?`, `split?`, `seed?`, `keepFrames?`, `skipProblems?`, `recipe?`) | `200 AgentExportProposal` | Stores an expiring export proposal in memory for human review in Overview (replaces earlier proposal for that project; never writes files). `409` if recipe revision is stale. |
| `POST /api/agent/runs` | Query: `?project=<id>` · Body: `{ exportId, modelId, epochs?, imageSize?, batch?, device?, seed? }` | `200 AgentStartedRun` | Starts a training run tagged `startedBy: "agent"`, applying `trainingDefaults` for omitted fields. |
| `POST /api/agent/runs/:id/cancel` | `?project=<id>` | `200 AgentCancelledRun` | Requests a graceful stop (`changed: false` if already `cancelling` — agents cannot force-kill a worker). |
| `POST /api/agent/runs/:id/publish` | Query: `?project=<id>` · Body: `{ "name": "..." }` | `200 AgentPublishedModel` | Publishes a completed run's best weights into `models/` and assigns it to the project. |

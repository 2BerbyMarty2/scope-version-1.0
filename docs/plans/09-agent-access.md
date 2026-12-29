# 09 · Agent access

Written 2026-12-28. 09.1 to 09.4 are built. [Headless Claude Code passed steps 1–6](16-verification-and-polish.md). Interactive Claude Code and Claude Desktop remain unverified. [Plan 12](12-background-exports-and-formats.md) added dataset checks and export proposals. Let an agent app on this computer (Claude Code, Claude Desktop or another MCP client) look through projects, count images, and start and follow training. Uses the server from [08.2](08-project-restructure.md), training from [06](06-training.md) and the image counts from [07](07-graph-dashboard.md).

## Goal

These should work from an agent, with the S.C.O.P.E. server running:

- "Which projects do I have, and how many images are in each?"
- "Which datasets can I train on?"
- "Train YOLO11n on the newest one for 50 epochs." The user approves, and the run appears in the Training tab.
- "How is it going?", "Stop it", "Add the result to my models."

**Not in this plan:** exporting datasets, labeling, sending images to the agent, deleting anything, editing projects, downloading models, a chat panel, and access from the web or a phone.

## Design

```text
Agent app  --stdio-->  server/src/mcp/  --HTTP + key-->  /api/agent/*  -->  existing modules
                       (thin adapter)                    (allowlist, redaction)
```

| Decision | Reason |
| --- | --- |
| The agent app starts a small MCP program over stdio | No extra port, and local MCP clients commonly support it. |
| That program calls the running server, never SQLite or `TrainingRuns` directly | The guard against two runs starting together (`starting` in [TrainingRuns.ts](../../server/src/TrainingRuns.ts)) lives in the server's memory. A second process would not see it. |
| Separate `/api/agent/*` routes, not the page's routes | The page's routes accept changes only with the page's own `Origin`. The adapter should not fake that header. Separate routes also keep the list of allowed actions short and in one place. |
| The server enforces the access level | The adapter and the agent can't raise it themselves through these tools. |
| Off until the user turns it on | Using a cloud model sends project details off this computer. |

### Access levels

Set in Settings, stored by the server beside the database in `agent.json` (readable only by the user), together with a random key.

| Level | Allows |
| --- | --- |
| **Off** (default) | Nothing. |
| **Look only** | The read tools. |
| **Look and train** | Also start, cancel and publish. |

The adapter reads the key from that file, so the user never copies it. Agent requests need the key. The server refuses any that carry an `Origin` or `Sec-Fetch-Site` header, so a web page can't use these routes.

**What this does not protect against:** a program running as the same user can read the key or the database. That includes an agent with its own shell access. The levels limit these tools and prevent accidents; they are not a sandbox. Say so in Settings.

### Approval

Tools that change something are marked as such with MCP annotations, so the agent app can ask first. Annotations are only hints, and an app may be set to skip the question. The enforced control is the access level. Don't add a "confirm" argument: the agent could fill it in itself.

### What leaves the computer

Return only the fields each tool lists. Never return full paths, project descriptions, image names or image contents. Show a folder by its last name only. In logs and error messages, replace the repository, run, dataset and home folders with short placeholders. Test this with paths containing spaces and with Windows separators.

## Tools

| Tool | Level | Returns or does | Built on |
| --- | --- | --- | --- |
| `list_projects` | Look | ID, name, tags, model and folder counts, creation date. Optional search text. | `ProjectRepository.list` |
| `get_project` | Look | Image, reviewed and needs-check counts per folder, labeled images, boxes, classes, assigned models. | `projectSummary` |
| `list_datasets` | Look | Exports with image counts per split, classes, whether the files are present, and `trainable` with a reason if not. | `ProjectRepository.exports` |
| `list_models` | Look | Downloaded models: ID, name, type, and whether they can be trained. | `scanModelFolders`, `modelType`, the catalog |
| `list_training_runs` | Look | State, progress, dataset, base model and best mAP. | `TrainingRuns.list` |
| `get_training_run` | Look | The same plus the latest and best epoch, error and, if asked for, the last 40 log lines. | `TrainingRuns.get` |
| `start_training` | Train | Starts a run and returns its ID at once. Doesn't wait for it to finish. | `TrainingRuns.start` |
| `cancel_training` | Train | Asks the run to stop. | `TrainingRuns.cancel` |
| `publish_model` | Train | Adds a completed run to the model library and assigns it to the project. | `TrainingRuns.publish` |

- A folder that can't be counted is `null` with a reason ("Open this folder once in the Annotation tab"), never 0. Any total says how many folders it leaves out.
- `start_training` requires a dataset and a model. The rest default to the Training form's values: 50 epochs, image size 640, batch 8, automatic device, seed 0. The reply repeats every setting used. Move these defaults out of [TrainingForm.tsx](../../client/src/components/training/TrainingForm.tsx) into `trainingSchema.ts` so both share them.
- `cancel_training` does nothing to a run that is already cancelling. Today a second cancel after 10 seconds kills the worker; keep that in the app only.
- Existing error messages go back to the agent as tool errors, so it can explain them. If the server isn't running, say how to start it.

## 09.1 · Access and read routes

- [x] Add `server/src/AgentAccess.ts`: read and write `agent.json`, create the key, compare it in constant time, turn access off if the file is damaged.
- [x] Add `GET` and `PUT /api/agent-access` for the Settings page, with the same own-page checks as other changes. Never return the key.
- [x] Add `server/src/routes/agent.ts` with the read routes, and register it in [app.ts](../../server/src/app.ts). Share the existing training runs object instead of creating another.
- [x] Define the reply shapes with Zod in `shared/src/agentSchema.ts`. Build replies field by field, so a new database column is never sent by accident.
- [x] Let only one image count run at a time, because each folder starts Python.
- [x] Test: off by default, wrong or missing key, browser headers refused, foreign `Host` refused, no paths in any reply, an uncountable folder, an unknown project.

## 09.2 · MCP adapter

- [x] Add `server/src/mcp/index.ts` using `@modelcontextprotocol/server` (2.6.0 on 2026-12-28, Node 20+, Zod 4) and pin the version. Add `zod` to the server's dependencies.
- [x] Register the six read tools with input and output schemas and `readOnlyHint: true`. Keep all logic in the server.
- [x] Find the database folder and port through [config.ts](../../server/src/config.ts), so `SCOPE_ROOT`, `SCOPE_PROJECT_DB` and `SCOPE_PORT` work here too.
- [x] Write logs to stderr only. Anything else on stdout breaks the protocol.
- [x] Test it by starting the real program against a temporary server, with `@modelcontextprotocol/client` as a development dependency. Cover the server being off and access being off.

**First usable result:** ask about projects and image counts from Claude Code.

## 09.3 · Settings and setup guide

- [x] Add an "Agent access" section to Settings: the three levels, what is shared, the limits above, and setup text with a copy button and this computer's real path.
- [x] Add a "Connect an agent" topic to the Guide.

For Claude Code, setup would look like this:

```bash
claude mcp add scope -- node /full/path/to/scope/server/src/mcp/index.ts
```

## 09.4 · Training tools

- [x] Add the start, cancel and publish routes and tools. Mark none as read-only, and mark cancel as destructive.
- [x] Record who started a run (`app` or `agent`) and show "Started by an agent" in Training and History. No migration was needed: a run's record is a JSON column, and one without `startedBy` means `app`.
- [x] Make the app notice agent changes. Training and History also check about every 10 s while idle and visible, projects reload when the page is shown again, and a newly published model shows a notice with a Reload button (the model list is still read once per page load).
- [x] Test: refused at Look only, two starts at once create one run, a dataset without validation images, a missing dataset, a second cancel, publishing twice.

A run starts as soon as an allowed agent asks; the control is the access level, which the person sets in Settings.

## Acceptance

Use the [demo data](../DEVELOPMENT.md#demo-data) or a temporary root and database, never the real ones.

1. With access off, every tool explains how to turn it on.
2. With Look only, compare the agent's counts with the Overview dashboard. Starting a run is refused.
3. With Look and train, start a one-epoch run on a tiny dataset from Claude Code. It appears in the open Training tab without a reload.
4. Close the agent app during a run. The run continues and can be found again.
5. Cancel one run and publish another. The model appears in the library.
6. Search every reply for the home folder path. There should be no matches.
7. Repeat steps 2 and 3 in Claude Desktop.

On 2026-12-29 steps 1 to 6 passed with headless Claude Code on demo data ([notes](../memory/sessions/2026-12-29.md)). Step 7 (Claude Desktop) has not been run.

Then run the server tests and `corepack pnpm build`, and update [Features](../FEATURES.md), [Architecture](../ARCHITECTURE.md), [Decisions](../DECISIONS.md), [Known issues](../KNOWN_ISSUES.md), `AGENTS.md` and the [handoff](../memory/MEMORY.md).

## Risks and unknowns

- **There is nothing to train on yet.** On 2026-12-28 the real database had two projects and no labels or exports. 09.1 to 09.3 are useful now; 09.4 needs a labeled, exported dataset for real use. The demo data has one for development.
- **Names and logs are untrusted text.** A project or class name could contain instructions aimed at the agent. Return them as data fields, never inside tool descriptions.
- **MCP is still changing.** The SDK's in-memory test transport covers only the older protocol version, so test through the real program.
- **Asking the user from inside a tool** (MCP elicitation) could strengthen approval. Its support over stdio and in each agent app is unconfirmed, so this plan doesn't rely on it.

## Later

- **Chat panel in the app,** reusing the `/api/agent/*` routes.
- **Labeling help,** only as suggestions the user accepts.

## Decisions and extensions

The [decision record](../DECISIONS.md) confirms that the access level controls training approval and that project and class names may reach cloud models when access is enabled.

[Plan 12](12-background-exports-and-formats.md) added `check_dataset` (Look only) and `propose_dataset_export` (Look and train). The user reviews an export proposal in Overview, chooses a destination and starts the background job.

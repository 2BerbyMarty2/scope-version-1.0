# 16 · Real-data verification, cross-platform checks and repo hygiene

Drafted 2026-12-28. Tracks the unverified acceptance checks listed in [HANDOFF.md](../../HANDOFF.md), [ROADMAP.md](../ROADMAP.md) and [09 · Agent access](09-agent-access.md), plus the open decisions and remaining developer tooling items from [AGENTS.md](../../AGENTS.md).

## Goal

- Verify the entire v2 workflow on real images, real native dialogs and real MCP agent apps (not stubs or toy fixtures).
- Close the two open repository/product decisions.
- Add automated client tests, linting and bundle-size measurement before the codebase grows further.

## 16.1 · Real-data end-to-end acceptance (Milestones 1–3)

- [x] **Annotation & recovery (Milestone 1):** Open two real photos (including same-named photos in two folders), draw boxes, mark a third empty, leave a fourth unreviewed, restart the server and verify all four states and untouched originals. Test replacing an image with a different aspect ratio and confirm the source-changed warning triggers.
- [x] **Try a model:** Run `leaf-detection-v1` on a real leaf photo and a blank photo; verify box alignment across browser resize and zoom; test the Cancel button mid-run; test a 16-bit grayscale image with a model.
- [ ] **Large export (Milestone 2):** Export a real dataset with 100+ images (with and without a preprocessing recipe), using the real native folder picker and real "Show in folder" button. Re-run with the same seed and confirm identical split membership.
  - 2026-12-29: export, recipe and same-seed split passed on 199 images. Still open: the real folder picker and real "Show in folder" (stand-ins were used). See [the notes](../memory/sessions/2026-12-29.md).
- [x] **Real training & evaluation (Milestone 3):** Train a YOLO11n model on a real exported dataset for multiple epochs, reload midway, publish the resulting weights, and compare predictions against the base model on held-out images.
- [ ] **Edge cases (when hardware is available):** Test CUDA execution, OOM batch-size fallback reporting, and recovery across computer sleep.

## 16.2 · Real MCP client verification (Phase 09 acceptance)

Run against `corepack pnpm demo` (never the real database):

- [ ] Connect **Claude Code** using the `claude mcp add` command from **Settings → Agent access** in the demo, including its root and port and walk through all 7 acceptance steps in [09-agent-access.md](09-agent-access.md):
  - [x] Access Off refuses every tool with setup guidance.
  - [x] Look only matches Overview dashboard counts and refuses `start_training`.
  - [x] Look and train starts a 1-epoch run that appears live in the open Training tab without reloading.
  - [x] Closing Claude Code mid-run leaves the training worker running and recoverable.
  - [x] Cancel one run and publish another; confirm the new-model banner appears.
  - [x] Inspect every tool reply and log tail for leaked home/repo paths.
  - 2026-12-29: the six checks above passed with headless Claude Code (`claude -p`, `--mcp-config` with the same command and variables as Settings shows). The banner was checked on the built app, because the dev server reloads the page instead. Still open: connecting with `claude mcp add` and an interactive session with its permission prompts. See [the notes](../memory/sessions/2026-12-29.md).
- [ ] Repeat the Look only and Look and train checks in **Claude Desktop**.
- [ ] Record results and any client-specific quirks in `docs/memory/sessions/`.

## 16.3 · Cross-platform checks (Windows and Linux)

- [ ] Verify `corepack pnpm install`, `build`, `test` and `.venv` Python tests on **Windows** (PowerShell `SystemInspector`, native folder picker in `file_manager/desktop.py`, Trash behavior, backslash path normalization and log redaction).
- [ ] Verify the same suite on **Linux** (XDG/desktop picker fallback, `lspci`/`lscpu`/`nvidia-smi`, Trash behavior).
- [ ] Record any platform-specific limitations in [KNOWN_ISSUES.md](../KNOWN_ISSUES.md).

## 16.4 · Repo hygiene, tooling and open decisions

- [x] **Decision — trained weights in git:** Decide whether `models/<id>/*.pt` files created by Publish should be gitignored (keeping only `models/leaf-detection-v1/` tracked, or using Git LFS) and document the rule in [DECISIONS.md](../DECISIONS.md) and `.gitignore`.
  - 2026-12-29: new weights are ignored; `leaf-detection-v1` stays tracked.
- [x] **Decision — agent access policy:** Confirm in [DECISIONS.md](../DECISIONS.md) that project/class names may be sent to cloud models once Agent access is enabled and that the access level (without a per-run app click) is the desired approval model.
  - 2026-12-29: accepted as is.
- [x] **Client tests (Vitest):** Install Vitest (already chosen in [AGENTS.md](../../AGENTS.md)) and add unit tests for critical client logic: `viewMath.ts`, `boxHistory.ts`, `annotationDraft.ts`, `compat.ts`, `compare.ts`, and `modelList.ts`. Wire into root `corepack pnpm test`.
- [x] **Linting and formatting:** Add Biome or ESLint + Prettier (chosen in [AGENTS.md](../../AGENTS.md)) with a `corepack pnpm lint` script covering `client/`, `server/` and `shared/`.
  - 2026-12-29: Biome, lint only. The formatter was not applied.
- [x] **Bundle & Vite cleanup:** Measure route load times for the ~890 kB client chunk and lazy-load heavy routes (`DevicePage`, `GraphTab`, `GuidePage`, `ModelPage`) if worthwhile; resolve the Vite 8 extensionless plugin import warning in [client/vite.config.ts](../../client/vite.config.ts).
  - 2026-12-29: measured, and lazy loading was not worth keeping. The import warning no longer appears, including with `--configLoader native`.

## Acceptance

All checked items above have dated test notes in `docs/memory/sessions/`, open decisions are recorded in [DECISIONS.md](../DECISIONS.md), and `corepack pnpm build`, `corepack pnpm test`, `corepack pnpm lint` and all four Python unittest suites pass cleanly.

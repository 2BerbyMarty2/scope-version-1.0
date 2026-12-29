# S.C.O.P.E. project memory

Last reviewed 2026-12-29

Start with the [latest session](sessions/2026-12-29.md), [decision summary](decisions.md)
and [lessons](lessons.md). The [feature inventory](../FEATURES.md) tracks implementation status.

## Where to resume

[HANDOFF.md](../../HANDOFF.md) lists the remaining work in order, how to split it between subagents, and what is unverified.

The main navigation now includes [Guide](../../client/src/pages/GuidePage.tsx).
Update its walkthroughs when tool labels, persistence or capabilities change.
The guide includes a Settings topic. App preferences use `scope-settings` and project metadata and default image directories use SQLite.

The v2 app runs from the root with `corepack pnpm dev`, after one `corepack pnpm install` there. The default URL is
[localhost:5173](http://localhost:5173/). The home page returned HTTP 200
during the last startup check. Chrome checks covered Guide navigation and Settings persistence.

Architecture notes in git history before v2 describe the v1 Flask app. For v2, start with
[the Vite configuration](../../client/vite.config.ts) and
[the server modules](../../server/README.md). The server provides the model
folder scan and local diagnostics endpoints.

## What survives a reload

- [Projects](../../client/src/store/projects.ts) persist in `data/.scope/projects.sqlite`. Earlier records under
  `scope-projects` can be imported from the Projects page.
- [Annotation](../../client/src/pages/project/AnnotationTab.tsx) saves classes and boxes for real images in SQLite. Real image edits autosave, with same-tab recovery for interrupted saves. Empty reviews require confirmation. Practice boxes and preprocessing steps not saved as a recipe remain temporary.

## Open work

Trying a model (Annotate → Suggestions) training on an export and run history work. The editor has zoom, pan, undo and class rename. Confirmed folders are remembered, datasets can be re-added, and a whole folder can be preprocessed. Every task in [HANDOFF](../../HANDOFF.md) is done, including agent access; what remains is extensions (polygons and the rest of plans 11–16) and the checks under "Not verified yet".

Annotation shows folder review progress and can navigate across thumbnail pages.
Graph flows are saved per project, and Overview has a dashboard. The [nine plans](../plans/README.md)
cover the workflow through training and run comparison, plus a project restructure and agent access (all built; see each plan for what is left). Images are read through the Python file manager, and confirmed folders are remembered.
The `/api` routes run in the Fastify server in `server/`. The contracts it shares with the client are in `shared/src/` (plan 08, built).

The Preprocess panel shows real Python results on project images. Steps can be saved as named, versioned recipes. Boxes follow the geometry steps in the preview; saved labels never change. Overview exports reviewed images as a versioned YOLO dataset, with or without a recipe. Finished exports are recorded in SQLite and listed there. The Training tab trains on them. A whole folder can also be preprocessed without an export.
Labels now follow reassigned, moved and renamed images. [Known issues](../KNOWN_ISSUES.md) lists the remaining cases.

Plan 16.1 was run on 2026-12-29 with public leaf photos: annotation recovery, try a model and training with publish passed. The real folder picker, "Show in folder", CUDA, out of memory and sleep are still unverified.

Plan 16.4 was done on 2026-12-29: client tests, `corepack pnpm lint` and the rule that keeps new weights out of git.

Plan 16.2 was run for Claude Code on 2026-12-29 (headless): acceptance steps 1 to 6 passed. Claude Desktop and interactive use are still unverified.

## Keeping this handoff useful

Update the review date and replace stale details when work changes hands.
Record what was verified, unresolved decisions and the next agreed task.
Keep credentials and private machine details out of this file.

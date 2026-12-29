# S.C.O.P.E. project memory

Last reviewed 2026-12-29

Start with the [latest session](sessions/2026-12-29.md), [decision summary](decisions.md)
and [lessons](lessons.md). The [feature inventory](../FEATURES.md) tracks implementation status.

## Where to resume

[HANDOFF.md](../../HANDOFF.md) records completed tasks and outstanding checks.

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

## Implementation and open work

[Plans 01–12](../plans/README.md) are built. The editor supports zoom, pan, undo, class renaming and suggestions on one image. Confirmed folders reopen for reading. Labels follow reassigned, moved and renamed images with [some limitations](../KNOWN_ISSUES.md).

Preprocessing runs in Python. Named recipes keep their revision history. Preview boxes move with the image without changing saved labels. Folder processing and dataset exports continue when navigating away. Overview lists YOLO, COCO JSON and Pascal VOC exports. Only YOLO detection exports can be used for training. History supports comparison and publishing.

Plans 13–15 cover polygons, batch and video inference, and executable graphs. Graphs currently save the diagram only. [Plan 16](../plans/16-verification-and-polish.md) tracks the remaining checks, including Windows and Linux. [Plan 18](../plans/18-project-workflows.md) steps 18.4.1–18.4.3 are built: configurable project workflows, visible tabs, dynamic editor panels, Overview workflow steps & active jobs, and the Output tab (naming preview, folder delivery, streamed ZIP downloads, and shared Training dataset export); Plan 17.2 managed Data/in-project storage remains pending.

Plan 16.1 was run on 2026-12-29 with public leaf photos: annotation recovery, try a model and training with publish passed. The real folder picker, "Show in folder", CUDA, out of memory and sleep are still unverified.

Plan 16.4 was done on 2026-12-29: client tests, `corepack pnpm lint` and the rule that keeps new weights out of git.

Plan 16.2 was run for Claude Code on 2026-12-29 (headless): acceptance steps 1 to 6 passed. Claude Desktop and interactive use are still unverified.

## Keeping this handoff useful

Update the review date and replace stale details when work changes hands.
Record what was verified, unresolved decisions and the next agreed task.
Keep credentials and private machine details out of this file.

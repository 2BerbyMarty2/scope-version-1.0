# Changelog

## Unreleased v2

This baseline describes the working tree reviewed on 2026-12-28. It does not assign release dates to existing features.

- Stopped training runs can be resumed, old runs can be deleted, deleting a project clears its run folders, and the Training form warns when this computer may struggle.
- Folders can be picked with Browse…, projects exported and imported as files, the database backed up from Settings, and earlier recipe versions opened.
- Dataset exports and folder runs keep going when the page is left and can be cancelled, datasets can be written as COCO JSON or Pascal VOC, and an agent can check a dataset and propose an export for you to start.
- Agent access: an agent app can read projects and training runs through MCP and, if Look and train is chosen in Settings, start, cancel and publish training.
- The web client now uses React, TypeScript and Vite. Projects and their assignments persist in a local SQLite database. Projects from earlier browser storage can be imported.
- The model library combines catalog descriptions with local weight file information.
- The Device page combines browser readings, Node system inspection and Python diagnostics.
- The annotation editor opens real project images and autosaves classes and boxes, with draft recovery and folder review progress. Preprocessing steps run through Python and show the real result on project images, and can be saved as named recipes. Boxes follow crops, flips, resizes and rotations.
- Project Overview exports reviewed images and boxes as a versioned YOLO dataset, with a repeatable split and an optional recipe. Earlier exports are listed there. Graph flows are saved per project.
- One `corepack pnpm install` in the root now covers the client, the server and the new `shared/` package with their common contracts. Run it once after updating.
- Added an in-app Guide and app Settings.
- Python modules provide image processing and directory operations. The editor uses the directory module to read images.
- Added a [documentation index](README.md), [project memory](docs/memory/MEMORY.md) and [phased plans](docs/plans/README.md).

See [known issues](docs/KNOWN_ISSUES.md) before using the editors for dataset work.

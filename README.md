# S.C.O.P.E.

Smart Custom Object Project Environment is a local workspace for organizing computer vision projects, exploring models and trying out annotation tools. This is the v2 React application.

**Before you label images** — Annotation opens real project images and saves classes and boxes in the local database. Edits save automatically on real images. Confirm empty images explicitly. You can export a YOLO dataset, train a detection model on it and compare runs.

## Run locally

Use Node.js 24 with Corepack available. From the repository root, run

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Open [S.C.O.P.E.](http://localhost:5173/) or the local URL printed by Vite. Stop the server with Ctrl+C. Opening project images and running diagnostics also need Python. Its setup is in [Development](docs/DEVELOPMENT.md).

## Try the app

1. Open a sample project and inspect its assigned directories and models.
2. Open a model to compare its specifications, support status and local files.
3. Visit Device to review compatibility estimates. Review the proposed checks before enabling more detailed diagnostics.

## Find your way around

| Goal | Start here |
| --- | --- |
| Resume work from the last session | [Project memory](docs/memory/MEMORY.md) |
| Check what works and what can be lost | [Features](docs/FEATURES.md) · [Known issues](docs/KNOWN_ISSUES.md) |
| Understand or change the code | [Architecture](docs/ARCHITECTURE.md) · [API Docs](docs/api/README.md) · [Python Docs](docs/python/README.md) · [Decisions](docs/DECISIONS.md) · [Development](docs/DEVELOPMENT.md) |
| See who the app is for | [User flows](docs/user-flows/README.md) |
| Choose a next task | [Proposed roadmap](docs/ROADMAP.md) · [Plans](docs/plans/README.md) · [Ideas](docs/IDEAS.md) |
| Review changes | [Changelog](CHANGELOG.md) |

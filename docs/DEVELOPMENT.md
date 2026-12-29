# Development

## Web client

The baseline used Node.js 24.18.1 and pnpm 10.11.0. The root [package.json](../package.json) pins pnpm, and one install covers `client/`, `server/` and `shared/`. With Corepack available, start at the repository root.

```sh
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

Keep the server local. Use the URL printed by Vite, normally http://localhost:5173/. A different port has separate app preferences, device results and annotation drafts. Projects and saved annotations are shared because they live in the database.

Run these checks from the root. Stop `dev` before running `start` because both use port 5174. Restart `dev` or `demo` after editing server code.

```sh
corepack pnpm typecheck
corepack pnpm build
corepack pnpm test
corepack pnpm lint
corepack pnpm start   # after a build: http://localhost:5174/
```

The build runs TypeScript checks before writing `client/dist/`. `pnpm start` serves that build and the API.

## Project database

Node 24 provides SQLite for the server. Project records,
annotations, folder permissions, graphs, recipes, training requests and export records are stored in the ignored `data/.scope/projects.sqlite` file. Set `SCOPE_PROJECT_DB` to an
absolute path to use a separate database, such as for a disposable browser test.
Use **Settings → Back up database** to save a SQLite snapshot. Back up images, datasets, run folders and model files separately. For a single project, use **Export project** in project Settings and **Import project file** on Projects. The Projects page can import
earlier browser records without removing the originals.

The database, `runs/` and `agent.json` form a workspace. Its location is saved in `.scope-workspace.json` in the root (ignored by git). `SCOPE_PROJECT_DB` overrides it and never reads or writes that file; a database not named `projects.sqlite` gets `<name>.workspace/` beside it.

## Demo data

To try training and other features without your own pictures, run this from the root. See [Python setup](#python-modules) below. The demo copies local models when created. If YOLO11n is missing, download it from Models in the demo before training.

```sh
corepack pnpm demo           # http://localhost:5273/
corepack pnpm demo --reset   # stop the demo first; deletes its data and makes it again
```

| Project | Use it for |
| --- | --- |
| Demo shapes | 75 generated pictures with circles, squares and triangles: 60 reviewed, 15 left to label. Its dataset `demo-shapes-v1` is ready in the Training tab. 15 epochs at image size 320 took about half a minute on an Apple M3. |
| Demo unlabeled | 12 pictures without labels or a dataset, to see what a project that can't be trained looks like. |

The two standard sample projects are there too, and their folders don't exist. The demo has its own database, runs and copy of `models/` in the ignored `data/.scope/demo/`, and its own ports (5273 and 5274), so it can run beside the normal app and never changes your data. The scores say nothing about real photos: the shapes are easy on purpose. The generator is [demo-data.ts](../server/scripts/demo-data.ts).

## Python modules

The baseline used Python 3.13.6. Reuse an existing `.venv` if available. For a new environment on macOS or Linux, run from the repository root.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r vision/requirements.txt -r file_manager/requirements.txt -r computer_diagnostics/requirements.txt
```

This covers [vision](../vision/README.md), the Pillow dependency for opening project images through [file management](../file_manager/README.md), and psutil, which most [diagnostics](../computer_diagnostics/README.md) sections need. Diagnostics reports other missing packages without failing. For training, inference and YOLO timing, install compatible versions of PyTorch and Ultralytics in the same environment, for example with `.venv/bin/python -m pip install torch ultralytics`. Timing builds YOLO11n with random weights. Training and inference need local model weights. The baseline used an existing environment, so a clean installation remains unverified.

## Tests

Run from the repository root. `corepack pnpm test` runs the server tests with `node --test`, then the client tests with Vitest (`client/test/`, plain logic only). `corepack pnpm lint` runs Biome; [biome.jsonc](../biome.jsonc) says why each switched-off rule is off, and its formatter is off. The server contract suite uses the local Python environment. Several tests read real hardware details and may fail under restricted permissions.

```sh
corepack pnpm test
corepack pnpm lint
.venv/bin/python -m unittest discover -s vision/tests -t .
.venv/bin/python -m unittest discover -s file_manager/tests -t .
.venv/bin/python -m unittest discover -s dataset_export/tests -t .
.venv/bin/python -m unittest discover -s computer_diagnostics/tests -t .
```

## Manual checks after UI changes

1. Create a temporary project, assign a model, reload and confirm the assignment remains.
2. Open the model from Overview and confirm its library entry is selected.
3. In Annotation, create a class and a box on the sample. Check that changing tools preserves the box while the editor stays mounted. Then use a disposable image folder to save a box, reload and check that the remembered folder reopens and the box returns.
4. On Device, review the proposed checks before enabling diagnostics. Check the fallback display when a reading is unavailable.
5. Delete only the temporary test project.

## Conventions

`client/src` and `server/src` never import from each other: what both need is in `shared/src/`, imported as `@scope/shared/<file>`. Keep React, browser and Node code out of `shared/`, and Tailwind classes too, since Tailwind doesn't look there. Tests may import from both sides.

Use the theme tokens in [index.css](../client/src/index.css) and shared controls in [components](../client/src/components/). When changing saved project fields, update the [project schema](../shared/src/projectSchema.ts). When changing tables, raise `user_version` and extend the migration in the [project repository](../server/src/ProjectRepository.ts). When changing diagnostic output, test both the Python producer and the TypeScript parser.

After a significant change, update [feature status](FEATURES.md), [known limitations](KNOWN_ISSUES.md) and the [handoff](memory/MEMORY.md) where relevant.

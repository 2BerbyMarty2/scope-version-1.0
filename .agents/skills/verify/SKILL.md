---
name: verify
description: Run the S.C.O.P.E. checks that match what changed (typecheck, lint, server, client and Python tests) and report the results. Use after changing code, before committing or pushing, or when the user asks whether it works.
---

# Verify

Run from the repo root. `pnpm` is not installed globally: use `corepack pnpm`.

## 1. See what changed

`git status --short` (for committed work, `git diff --name-only origin/main...`).

## 2. Run what matches

| Changed | Run |
|---|---|
| any `.ts` / `.tsx` / config | `corepack pnpm typecheck && corepack pnpm lint && corepack pnpm test` |
| `vision/`, `file_manager/`, `dataset_export/`, `computer_diagnostics/` | `.venv/bin/python -m unittest discover -s <package>/tests -t .` **and** `corepack pnpm test` |
| dependencies, `vite.config.ts`, `model-info/` | also `corepack pnpm build` |
| docs only | nothing; check that the links resolve |

`corepack pnpm test` runs `node --test server/test/*.test.ts`, then Vitest. If the first fails,
Vitest doesn't run.

Don't pipe a command into `tail` or `grep` and trust the exit code; it is the pipe's.

## 3. Things that break away from where you edited

- A changed Python reply (`file_manager/project_images.py`, `computer_diagnostics`, …) also means: the
  check in `server/src/`, the Zod schema in `shared/src/`, and **stub modules inside server tests**
  (`server/test/agent.test.ts` writes its own `project_images.py`).
- A test that skips without Python or a library was not run. Say which were skipped.

## 4. What the tests don't cover

There are no component or browser tests. For a UI change, look at it in the app on demo data (see the
`ui-audit` skill) and try what you changed. The server doesn't reload in `dev` or `demo`: restart it
after editing server code.

## 5. Report

What ran, pass or fail with counts, and what was not checked. Quote failures. Fix a failure your
change caused; if it was already failing, show that and say so. Never weaken or skip a test to make
it pass.

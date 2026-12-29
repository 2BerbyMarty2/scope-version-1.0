# Decisions to carry forward

## 2026-12-28 · Documentation layout

- Use `docs/` for shared documentation and `docs/memory/MEMORY.md` for the current handoff. Keep dated evidence under `sessions/`.
- Keep technical decisions in [the decision record](../DECISIONS.md). Link to that record when a decision changes what the next session should do.
- Keep the existing module guides close to their code. The [architecture overview](../ARCHITECTURE.md) connects them.

## 2026-12-28 · Project layout

- Install from the root. Contracts go in `shared/src/`; `client/src` and `server/src` never import from each other. Keep the names `client/` and `server/` and leave the Python packages in the root. See [plan 08](../plans/08-project-restructure.md).

## Storage and server

Project and annotation storage, browser import and image access are decided and recorded in [the decision record](../DECISIONS.md). The Fastify server has replaced the Vite plugins.

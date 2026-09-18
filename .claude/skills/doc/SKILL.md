---
name: doc
description: Maintain this project's lightweight docs system (CHANGELOG.md, docs/IDEAS.md, docs/plans/) without loading any of it into every session. Use when the user says "/doc", or asks to log a change, note an idea, or save/start a plan for this project.
---

This project keeps docs that are read on demand, not auto-loaded (only `CLAUDE.md` is loaded every session — see its "Docs map" section). This skill is how those files get maintained, so upkeep doesn't require re-reading them first.

The text after `/doc` is `<subcommand> <rest>`. Match `<subcommand>` (case-insensitive) and follow the matching instructions below. If there's no argument, or the subcommand doesn't match any of these, just show the three options (`log`, `idea`, `plan`) and stop — don't guess.

## `log <message>`

Insert one new line into `CHANGELOG.md`, directly below the intro paragraph (newest entry on top, so the most recent change is always the first bullet):

```
- YYYY-MM-DD: <message>
```

Use today's actual date. Keep `<message>` close to what the user typed — don't pad it into marketing copy. Don't touch any other line in the file.

## `idea <text>`

Append one bullet to the end of `docs/IDEAS.md`:

```
- <text>
```

No dating, no categorization — it's a scratchpad. Don't reorganize existing bullets.

## `plan <title>`

1. Slugify `<title>` (lowercase, spaces → hyphens, strip anything not alphanumeric/hyphen) and create `docs/plans/YYYY-MM-DD-<slug>.md` (today's date) with:

   ```markdown
   # <title>

   - **Status:** draft
   - **Date:** YYYY-MM-DD

   ## Goal

   ## Approach

   ## Notes
   ```

2. Add a row for it to the top of the table in `docs/plans/README.md` (newest first): `| YYYY-MM-DD | [<title>](<filename>) | draft |`.

Leave the `## Goal` / `## Approach` sections empty for the user to fill in, unless they gave enough detail in the request to draft them — in that case, draft them, but keep `Status: draft` until they say otherwise.

## After any subcommand

Confirm what was written and where, in one short line. Don't summarize the whole file back to the user — they can open it if they want to see it.

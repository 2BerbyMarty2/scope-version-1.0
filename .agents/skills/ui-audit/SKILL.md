---
name: ui-audit
description: Audit the S.C.O.P.E. interface with real screenshots and report what to fix, most important first. Use when the user asks for a UI audit or review, "what's wrong with this page", or to check that a screen looks right after a change.
---

# UI audit

Report only; change code when the user asks for it. Audit the pages the user names, or all of them.

## 1. Run the app on demo data

Never audit on the user's real database. `corepack pnpm demo` serves http://localhost:5273/. If that
port already answers, use it and leave it running; otherwise start it in the background and stop only
what you started. Server code changes need a restart.

Project ids come from `curl -s localhost:5273/api/projects`.

## 2. Screenshot every page

Routes: `/`, `/models`, `/models/<id>`, `/device`, `/guide`, `/settings`, and
`/project/<id>` with `/annotation`, `/training`, `/graph`, `/history`, `/settings`.
`/annotation?directory=<directoryId>&image=<name>` opens an image.

Widths: **1500**, **1100**, **800** and **390**. Use your browser tool if you have one, else:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless --disable-gpu \
  --user-data-dir=<temp dir>/chrome --window-size=1500,900 --virtual-time-budget=9000 \
  --screenshot=<temp dir>/page.png <url>
```

Headless Chrome may not go as narrow as 390; say so if that width wasn't really checked. Look at
each screenshot. A screenshot can't show hover, focus, menus, dialogs, drag or shortcuts: drive them
with a browser tool, or list them as not checked.

## 3. What to look for

**Layout**
- Content pages sit in the same centered `max-w-6xl` column; only Graph and Annotation use the full
  window. Nothing jumps sideways between pages.
- Canvases fill the height that is left; no large dead areas, no double scrollbars.
- Nothing overflows, overlaps or is cut off; long names truncate. Sticky bars don't cover content.
- The main task has the most space. Rare actions are in a menu, not taking rows.

**Theme** (dark only, like Obsidian)
- Theme tokens (`bg-panel`, `text-muted`, `border-line`, `bg-accent`…), no raw hex, no zinc or
  emerald classes, no `dark:` variants. Check all three accents if color is involved.
- Flat surfaces, thin borders, compact spacing, `rounded-md` controls, `rounded-lg` cards.

**Consistency**
- The same thing looks and is worded the same everywhere (buttons from `src/styles.ts`, tabs,
  segmented controls, menus, page headings).
- Each screen has one clear primary action.

**States**
- Loading, empty, error, disabled and very long lists. Unknown values say "Not available", never 0.

**Accessibility**
- Contrast of `text-faint` and disabled controls; status never by color alone.
- Visible focus, a sensible tab order, names on icon-only buttons, one `h1` per page.
- Targets large enough on a narrow screen; shortcuts stay off while typing or in a dialog.

**Wording**
- Short, plain and true. The Guide matches what the screen actually shows.

## 4. Report

Most important first. Each finding: the page and width, what is wrong and why it matters, the fix,
and the file (`client/src/...:line`). Mark each **broken** (can't use it), **confusing** or
**polish**. Confirm a finding in the code before reporting it, keep taste apart from defects, and end
with what was not checked. Don't pad the list.

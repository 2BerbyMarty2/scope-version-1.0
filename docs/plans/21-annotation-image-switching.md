# 21 · Smooth image switching in Label

Proposed. Depends on 02 and the document hook from 20. Start with the client. No schema change.

In the recording around 1.17–1.38 s, the canvas and sidebar clear, a loading message appears, then the next image opens. The goal is one visual change per completed navigation, even on a slow disk.

## 21.1 · Keep the last complete view visible

- [x] In `AnnotationTab.tsx`, separate the requested selection from the displayed document. Today `onSelect` calls `closeImage()` immediately. Split its leave checks from its reset so navigation can preserve the outgoing view. Keep existing guards for active gestures, saves and drafts that could not be stored.
- [x] In `useAnnotationDocument.ts`, keep the displayed selection, saved record, draft key, classes, boxes and viewport together. While switching, suspend autosave and block mutations including keyboard shortcuts, review and suggestion acceptance. Keep the outgoing draft recoverable. Never pair a new filename with an old fingerprint, save or draft.
- [x] Load the target annotations, then use their fingerprint for the full image URL. Decode the incoming image off-screen with `HTMLImageElement.decode()`. Keep that decoded element ready for display to avoid a second load. Resolve draft recovery against the target revision and fingerprint.
- [x] In one React commit, reveal the decoded image with its filename, dimensions, classes, boxes and review state. Reset per-image history, selection, hidden boxes and zoom at this point. Invalidate old suggestions and processed previews. Keep toolbar, sidebar, filmstrip and footer mounted.

## 21.2 · Handle rapid navigation and delays

- [x] Let A/D and filmstrip clicks supersede pending loads in `ProjectImageList.tsx`. Advance from the latest requested index. Distinguish the pending thumbnail from the displayed image. Abort obsolete fetches and check a request generation after every asynchronous step, including decode and errors.
- [x] For the first 150 ms show no loader. Then show a thin indeterminate accent bar over the canvas edge. After 1 s add a polite status naming the target. Use a static line for reduced motion. Clear timers on completion, cancellation and unmount. Use a neutral canvas on first open.
- [x] On failure, identify the failed target and offer Retry or return to the displayed image. Keep edits locked until the active image is unambiguous. Clear the view immediately on folder, grant or project change.

## 21.3 · Preload adjacent images

- [x] Measure cold and repeat navigation first. After a successful swap, warm the next and previous images during idle time, one at a time. Prioritize foreground work and cancel stale preloads.
- [x] Reuse decoded pixels only with a matching grant, file identity and verified fingerprint. Always fetch current annotations on selection. Opening annotations can reconnect detached labels, so avoid speculative annotation reads. If a neighbor lacks a verified fingerprint, skip it initially and evaluate a read-only fingerprint source separately.
- [x] Limit cached neighbors to two with a decoded byte budget. Release evicted resources and clear the cache on refresh, scope change or unmount. Preload failures stay silent.

## Acceptance checks

- [x] Add Vitest coverage for out-of-order completion, stale decode failures, timer cleanup, draft isolation and cache invalidation. Run `corepack pnpm typecheck`, `corepack pnpm test` and `corepack pnpm lint`.
- [ ] Record rapid A/D, thumbnail jumps and Save & next on disposable demo data at desktop and phone widths. Check frame by frame for blank flashes, sidebar shifts and mismatched boxes. Only the final requested image should become editable.
- [ ] Simulate fast, 300 ms and 1.5 s loads, missing files, revoked access and failed saves. Revisit an edited image and verify its draft, undo history reset and empty-review safeguards. Check preprocessing and reduced motion.
- [ ] Compare time from selection to editable display and peak memory with preloading on and off. Ship 21.1–21.2 independently if preloading adds cost without a measurable benefit.

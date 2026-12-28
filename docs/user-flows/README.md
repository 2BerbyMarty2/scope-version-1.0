# User flows

Five target scenarios for shaping the app. These are proposals, not commitments. Statuses reflect [Features](../FEATURES.md) and the [plans](../plans/README.md) on 2026-12-28.

| Scenario | Examples of what it needs |
| --- | --- |
| [Factory defect inspection](01-defect-inspection.md) | Balanced splits and per-class results for rare defects; a saved pass/fail threshold |
| [Wildlife camera traps](02-wildlife-camera-traps.md) | Recursive import that copes with tens of thousands of images; batch inference |
| [Lab or microscopy counting](03-lab-counting.md) | Zoom and pan in the editor; tiling |
| [Recycling sorting](04-recycling-sorting.md) | Video frame extraction; augmentation controls |
| [Construction site safety](05-site-safety.md) | Video input; face blurring |

## The shared loop

Label a few images, train, auto-label more, correct, retrain, then use the model elsewhere. Defect inspection (rare objects, precision) and camera traps (huge volume, speed) are the suggested pair to design against.

## Status key

| Status | Meaning |
| --- | --- |
| Available | Works in the app today |
| Prototype | Partly works; see [Features](../FEATURES.md) |
| Planned | Described in a plan, not built |
| Idea | Listed in [Ideas](../IDEAS.md) |
| Not planned | New work that no plan covers yet |

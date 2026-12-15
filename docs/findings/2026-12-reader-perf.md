# Reader performance (roadmap phase 5), 2026-12

Device: Retroid Pocket Duo, bottom screen, WebView over adb + DevTools. Harness: `tools/perf/perf.mjs`; tables from
`node tools/perf/compare.mjs baseline after final`. Columns are janky % / gfxinfo p95 ms / longest main-thread task ms.
`baseline` = original reader, `after` = 7d01a76 (content-visibility chunks), `final` = this work. Results in `tools/perf/results/`.
Cold start to home, median: 1738 / 1665 / 1706 ms (budget 2 s).

## Before / after

| Scenario | CPU | baseline | 7d01a76 | final |
|---|---|---|---|---|
| open-guide | 1x | 50 / 26 / 372 | 2.1 / 10 / 275 | 25 / 14 / 61 (4 frames, noisy) |
| open-guide | 4x | 75 / 27 / 4364 | 0 / 12 / 1584 | 0 / 13 / 211 |
| open-guide | 6x | 75 / 29 / 6721 | 0 / 12 / 735 | 0 / 12 / 319 |
| scroll as-authored (first) | 1x | 0.1 / 16 / 0 | 0.2 / 7 / 0 | 0 / 7 / 0 |
| scroll as-authored (first) | 4x | 0 / 7 / 67 | 0.2 / 7 / 130 | 0 / 7 / 60 |
| scroll as-authored (first) | 6x | 0.1 / 8 / 121 | 0.1 / 14 / 585 | 0 / 7 / 72 |
| scroll as-authored (second pass) | 6x | - | - | 0 / 7 / 55 |
| panel open/close x5 | 1x | 3.2 / 10 / 0 | 4.1 / 13 / 465 | 0.2 / 10 / 0 |
| panel open/close x5 | 4x | 3.0 / 10 / 232 | 0.7 / 5 / 1722 | 0 / 7 / 0 |
| panel open/close x5 | 6x | 3.0 / 13 / 351 | 2.6 / 7 / 1327 | 0 / 7 / 58 |
| rewrap toggle (first) | 1x | 3.9 / 21 / 649 | 6.6 / 16 / 271 | 1.9 / 11 / 299 |
| rewrap toggle (first) | 4x | 3.6 / 13 / 221 | 3.8 / 9 / 2211 | 2.2 / 13 / 1320 |
| rewrap toggle (first) | 6x | 0 / 5 / 0 | 3.7 / 15 / 3335 | 1.7 / 10 / 2167 |
| rewrap toggle back / again (cached) | 4x | - | - | 0.9 / 7 / 98 ; 1.2 / 6 / 237 |
| rewrap toggle back / again (cached) | 6x | - | - | 1.3 / 13 / 158 ; 0.6 / 6 / 362 |
| scroll rewrap | 6x | 0.1 / 7 / 115 | 1.5 / 7 / 701 | 0 / 7 / 63 |

The baseline rewrap-toggle rows look unreliable (the 6x row shows no work at all, so the toggle was probably not captured); I did not investigate.
Panel pin toggle (30-45% janky at 7d01a76) was removed, so it has no final row.
Run-to-run noise on long-task maxima is large (a single outlier task decides it); treat differences under about 2x as noise.

## What bought what

1. **Remove panel pin**: the feature and its perf scenario are gone; no measurable effect on the other scenarios.
2. **One text node per as-authored chunk** (9.2k DOM nodes down to about 150): the big win. Panel open longest task 1.7-3.1 s down to 0-60 ms
   at 4-6x (the panel's `inert` toggle and style invalidation walked every node), open-guide 735-2529 ms down to about 300 ms, first-scroll
   spikes 585-700 ms down to 55-75 ms. Position inside a chunk is chunk top + line x (chunk height / lines). Over-fit (text above the
   fit size) still needs per-line elements: a hanging indent differs per line and no shipped CSS does it (`text-indent: each-line` is not available).
3. **Remove `text-wrap: pretty`**: no measurable effect on the rewrap toggle (1494 vs 1505 ms at 4x). `overflow-wrap: anywhere` and
   the font stack also made no difference in single-recalc experiments. The cost is style recalc, about 45 us per element on this device, and
   it covers the whole tree even for chunks skipped by `content-visibility: auto` (only `content-visibility: hidden` defers it).
   Removed anyway as requested; it was not the cause.
4. **Keep both trees** (hidden one is `content-visibility: hidden`): toggling back is a swap, 100-360 ms at 4-6x instead of 1.3-2.2 s.
   The second tree is built lazily on first toggle. Prebuilding it in idle time (one chunk per `requestIdleCallback`) was tried and
   reverted: the DOM was already built when the toggle came and the first toggle was the same, because the cost is the first style
   recalc plus compositor commit of a never-shown tree, not building it.
5. **Chunk pre-warm**: not done. After task 2 the first-scroll spike is 55-75 ms at 6x and a second pass over the same region is not
   faster (`scroll-asauthored-second`), so there is nothing to pre-warm.

## Remaining misses

- **First rewrap toggle**: longest task about 1.3 s at 4x, 2.2 s at 6x (about 0.3 s at 1x). About 1,590 elements (661 prose paragraphs, 705
  kept blocks) take roughly 240 ms (4x) of style recalc, 240 ms of commit and 190 ms of React work in one task. Options:
  (a) group consecutive prose paragraphs into one element (`white-space: pre-line`, blank line between paragraphs), which cuts about
  25% of the elements (661 to 373 runs) and changes paragraph spacing slightly; kept blocks cannot be grouped because each has its own fit size;
  (b) build the rewrap tree incrementally (chunks near the reading position first, the rest in idle time) so the toggle commits a few chunks at a time;
  this is the more effective of the two, but needs care to keep the reading position stable while chunks above it appear.
- Panel and open-guide at 6x are within about 60-320 ms of long tasks; open-guide still has one task of about 300 ms.
- Saved position can be a few lines off after size or rewrap changes (unchanged from 7d01a76).
- Not verified: Android's native find UI (only `window.find` and in-app find were checked), 120 fps on the display itself (gfxinfo p95 is
  6-8 ms in scrolling scenarios, under the 8.3 ms budget; the frame rate was not read from the panel), and a real Snapdragon 662 (CPU throttling only).

## Rejected: JS virtualizer

A JS row virtualizer was tried and rejected. It moved row mounting onto the main thread during scroll (1x scroll p95 went 16 to 22 ms)
and native find broke, since unmounted rows are not in the DOM. `content-visibility: auto` keeps all text in the DOM, so native find works,
and the browser skips layout and paint for offscreen chunks.

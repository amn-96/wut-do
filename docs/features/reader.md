# Reader

## Multi-page and HTML guides

**Multi-page guides** (`kind: 'pages'`) are stored as one guide. Reader modes (setting `pageMode`): Pages (contents grouped by TOC heading, prev/next) and Scroll
(`joinPages`: one document, jump-to menu tracks position). Links between pages of the guide (`findPage`) stay in the reader. Readers never infer structure (heading
conventions vary too much): navigation is only what the source states (wiki TOC, the author's TOC/anchors). Rendering-only adjustments: spoilers tap to reveal, inline colors authored
for white pages get lightness flipped for the dark theme (hue kept), dead images hidden. Site HTML renders in an iframe sandboxed without scripts; `allow-same-origin` lets the reader size
it to its content and intercept links. WebKit (Safari on the web app) only delivers the reader's listeners with `allow-scripts`, so there the frame's CSP (`script-src 'none'`) is what blocks scripts.

## Images

**Images.** Image guides (`kind: 'image'`: GameFAQs maps, Neoseeker gallery maps/charts) are one or more full-size images, fitted to width, tap for actual size. On save,
ContentService also saves every image the guide shows (`imageUrls`/`fetchAssets`, core/src/content/assets.ts) into `content.assets`, keyed by original URL, via `HttpClient.getBytes`
(best effort: failures, non-images, images over 8 MB and anything past 80 MB per guide stay remote). Readers swap in local URLs with `localizeImages`; blob URLs work inside the sandboxed frame
because it keeps the app's origin. GameFAQs map images live on the Cloudflare host, so they only work saved (via Chromium, `/proxy?bytes=1`).
After saving, `sizeImages` stamps each html `<img>` with its real `width`/`height` read from the file header (site values are often stale), so the frame reserves the right box. `HtmlFrame` holds such images in `data-src` and
sets `src` from a parent-side `IntersectionObserver` (1500 px margin) with `decoding="async"`: native `loading="lazy"` is ignored in the script-less sandboxed frame, so every image loaded at once before. Unsized images load as before.
**Lightbox** (`web/src/Lightbox.tsx`): tapping a figure (natural width 96 px or more, not inside a link) in an html guide opens it fit to the screen over the text; pinch (to 8x), double-tap (2.5x and back) and one-finger pan while zoomed;
tap outside the image, the close button or Android back closes. Hand-rolled on pointer events (about 100 lines, no dependency; the monorepo had no gesture library); gestures write only `transform` on the image, no layout and no React state.
Images of 320 px or less render `pixelated` (the pixel-art screenshots stay crisp zoomed).

**Reader state.** Position is saved per guide in its game record: source line for text guides, page plus fraction for site HTML, so it survives text size, rewrap and rotation. A-/A+ sit in
the reader bar; text guides scale from the size at which 80 columns fit, HTML guides change size in place (no frame reload, so find marks and position stay).

## Text guides
- Shown as authored: monospace, scaled so 80 columns fit the width at the default size (fits 4:3 and 16:9 handhelds); larger sizes wrap (pre-wrap, hanging indent under each line's own indentation)
  instead of scrolling sideways. "Rewrap" (`splitBlocks`, joins hard-wrapped prose) is opt-in per guide because it can misjudge tables; blocks it keeps as authored shrink so their widest line fits.
- **Contents = the author's own list** (`declaredToc`, core/src/text/toc.ts). Finds the declared "Table of Contents"/"Contents"/"Index", parses entries (numbering, levels by numbering style, Ctrl+F
  search codes like `[WK01]`/`CNTR`/`#1`), then locates each entry in the body: by search code, then a heading repeating the entry's number, then a standalone heading-shaped line; always after the previous
  entry. Unplaceable entries are shown disabled; guides with no declared list get no contents menu. A heuristic heading detector was removed: on real guides it returned ASCII art and bestiary lines.
  Measured on 14 real TXT guides (9 authors, 2000-2015; `test/fixtures/corpus`): 11 declare a list, 258/273 entries located (94.5%), spot-checked. Regression floor in `test/text.test.ts`.
- **Find** is literal and case-insensitive (`findMatches`) in every reader: TXT, HTML (text-node marks in the frame), multi-page (Pages counts per page and steps across pages; Scroll marks the joined document).

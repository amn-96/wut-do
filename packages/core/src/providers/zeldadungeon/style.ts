/**
 * The site's own walkthrough CSS (themes/zi5/css/walkthroughs.css) paints cream cards and brown picture frames for a light page.
 * This is the same layout re-expressed with the reader's colours (card and line are mixed from its text and background), so it holds on every reader theme.
 * It reaches the reader as `ViewDoc.css` (the frame is a separate document that loads no site CSS), applied when a guide is shown, not stored with it.
 */
export const ZD_CSS = `
:root { --zd-card: color-mix(in srgb, var(--reader-fg) 9%, var(--reader-bg)); --zd-line: color-mix(in srgb, var(--reader-fg) 22%, var(--reader-bg)); --zd-dim: color-mix(in srgb, var(--reader-fg) 80%, var(--reader-bg)); }
.scrn { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; margin: 0 0 14px; }
.scrn > .outwrap { box-sizing: border-box; flex: 0 1 calc(50% - 3px); min-width: 0; padding: 3px; border: 1px solid var(--zd-line); border-radius: 6px; background: var(--zd-card); }
.scrn.cols-1 > .outwrap { flex-basis: 100%; }
@media (min-width: 730px) { .scrn.cols-3 > .outwrap { flex-basis: calc(33.333% - 4px); } .scrn.cols-4 > .outwrap { flex-basis: calc(25% - 5px); } }
.scrn img { display: block; width: 100%; height: auto; margin: 0; border-radius: 3px; }
.summary { margin: 0 0 1em; padding: 8px; border-radius: 10px; background: var(--zd-card); }
.summary > h2 { margin: 0 0 6px; padding-left: 8px; border-bottom: 1px solid var(--zd-line); font-size: 1.15em; }
.summary aside { box-sizing: border-box; padding: 6px; }
.summary aside + aside { border-top: 1px dashed var(--zd-line); }
@media (min-width: 600px) { .summary aside { display: inline-block; vertical-align: top; width: 50%; } .summary aside + aside { border-top: 0; border-left: 1px dashed var(--zd-line); } }
.summary h6 { margin: 0 0 4px; font-size: .85em; color: var(--zd-dim); }
.summary dl { margin: 0; } .summary dt { float: left; clear: left; width: 7em; margin-right: 1em; text-align: right; font-size: .85em; color: var(--zd-dim); }
.summary dd { margin: 0 0 4px 8em; }
.summary table { margin: 0; } .summary th, .summary td { border: 0; padding: 2px 6px; } .summary th { text-align: right; background: none; }
.summary img { display: inline; margin: 0 1px; vertical-align: middle; }
.wt-tip, .wt-optional, .well { margin: 0 0 1em; padding: 8px 12px; border-radius: 10px; background: var(--zd-card); }
.wt-tip > h3, .wt-optional > h3 { margin: 0 0 6px; font-size: 1.05em; }
.wt-tip_enemy { border-left: 3px solid #c0554d; } .wt-tip_item { border-left: 3px solid #8e6bb0; } .wt-tip_linked { border-left: 3px solid #4f9a6a; }
.wt-tip img { float: right; margin: 0 0 8px 12px; }
.gallery { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; max-width: none !important; margin: 0 0 14px; padding: 0; list-style: none; }
.gallerybox { box-sizing: border-box; flex: 0 1 calc(50% - 3px); width: auto !important; min-width: 0; margin: 0; padding: 3px; border: 1px solid var(--zd-line); border-radius: 6px; background: var(--zd-card); }
.gallerybox .thumb { width: auto !important; height: auto !important; }
.gallerybox img { display: block; width: 100%; height: auto; border-radius: 3px; }
.gallerytext { padding: 2px 4px; font-size: .85em; }
.aligncenter { display: block; margin: 0 auto; } .alignleft { float: left; margin: 0 12px 6px 0; } .alignright { float: right; margin: 0 0 6px 12px; }
figure { margin: 0 0 1em; } figcaption, .wp-caption-text { font-size: .85em; color: var(--reader-dim); text-align: center; }
`;

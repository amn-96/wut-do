/**
 * Layout for the site's walkthrough blocks (screenshot strips, warning/tip callouts, key-facts card, Q&A), in the reader's colours
 * so it holds on every reader theme. Reaches the reader as `ViewDoc.css`, applied at display time, not stored with the guide.
 */
export const PG_CSS = `
:root { --pg-card: color-mix(in srgb, var(--reader-fg) 9%, var(--reader-bg)); --pg-line: color-mix(in srgb, var(--reader-fg) 22%, var(--reader-bg)); }
.source-pics { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 14px; }
.source-pics > figure { box-sizing: border-box; flex: 0 1 calc(50% - 3px); min-width: 0; margin: 0; padding: 3px; border: 1px solid var(--pg-line); border-radius: 6px; background: var(--pg-card); }
.source-pics img, .mapfig img, .videofig img { display: block; width: 100%; height: auto; image-rendering: pixelated; }
figure { margin: 0 0 1em; } figcaption, .meta, .source-eyebrow, .source-notice { font-size: .85em; color: var(--reader-dim); }
.meta { display: flex; gap: 1em; }
.source-warn, .source-tip, .keyfacts, .answer, .qa { margin: 0 0 1em; padding: 8px 12px; border-radius: 10px; background: var(--pg-card); }
.source-warn { border-left: 3px solid #c0554d; } .source-tip { border-left: 3px solid #4f9a6a; }
.source-warn > b, .source-tip > b { display: block; }
.keyfacts h2 { margin: 0 0 6px; font-size: 1.05em; } .keyfacts dl { margin: 0; } .kf { display: flex; gap: 1em; } .kf dt { min-width: 6em; color: var(--reader-dim); } .kf dd { margin: 0; }
.answer-q { margin: 0 0 6px; } .qa .pair + .pair { margin-top: 8px; } .qa .q { font-weight: bold; }
.tablewrap { overflow-x: auto; } table.data { border-collapse: collapse; } table.data th, table.data td { padding: 3px 6px; border: 1px solid var(--pg-line); }
`;

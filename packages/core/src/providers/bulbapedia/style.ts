/**
 * Bulbapedia's walkthrough TemplateStyles (party and Pokémon cards) and table classes, re-expressed with the reader's colours:
 * the site paints pale cards on a white page, which no dark theme survives.
 */
export const BULBA_CSS = `
:root { --bp-card: color-mix(in srgb, var(--reader-fg) 7%, var(--reader-bg)); }
.infobox { float: none !important; width: auto !important; margin: 0 auto 1em; }
.roundy, .expandable, .toccolours { border-radius: 10px; background: var(--bp-card); }
.roundy table, .expandable table { margin: 0; } .roundy table td, .roundy table th, table table table td, table table table th { border: 0; padding: 1px 4px; background: none; }
figure { float: right; max-width: 45%; margin: 0 0 8px 12px; } figure img { height: auto; } figcaption { font-size: .85em; color: var(--reader-dim); text-align: center; }
h2, h3, h4 { clear: both; }
/* The reader's own header fill comes from the app's palette, unreadable when the app is light and the reader dark. */
th { background: var(--bp-card); }
.partycontainer { display: block; margin: 0 0 1em; } .partycaption { display: flex; justify-content: center; gap: 8px; align-items: center; }
.partybox { margin: 5px auto; max-width: 640px; padding: 8px; border-radius: 10px; background: var(--bp-card); text-align: center; }
.partycenter { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 5px; text-align: center; }
.partyclass { font-size: 85%; } .partyname { font-size: larger; } .partygame, .partyreward { font-size: smaller; }
.partypokemongrid, .partypokemongrid2, .PKMNgrid { display: flex; flex-wrap: wrap; justify-content: center; gap: 5px; margin-top: 8px; }
.PKMNbox { display: flex; flex-flow: column; box-sizing: border-box; width: 316px; max-width: 100%; margin: 3px; padding: 5px; border: 1px solid var(--hairline); border-radius: 10px; }
.PKMNcolumns { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.PKMNleft, .PKMNright { display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; line-height: 1.3; }
.PKMNartbox { position: relative; } .PKMNshiny { position: absolute; right: 0; bottom: 0; }
.PKMNtypebox { display: inline-block; margin: 2px; padding: 2px 5px; border: 1px solid var(--hairline); border-radius: 3px; }
.PKMNsmall { font-size: 85%; } .PKMNlabel, .PKMNtypelabel { color: var(--reader-dim); padding-top: 4px; }
.PKMNmovegrid, .PKMNeffortgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 5px; }
.PKMNmovebox { display: flex; flex-wrap: wrap; justify-content: center; align-content: center; gap: 0 8px; min-height: 40px; border: 1px solid var(--hairline); border-radius: 10px; text-align: center; }
.PKMNmovebox:empty { visibility: hidden; } .PKMNmovename { width: 100%; }
`;

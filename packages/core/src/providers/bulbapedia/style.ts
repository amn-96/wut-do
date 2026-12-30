/**
 * Bulbapedia's walkthrough TemplateStyles (party and Pokémon cards) and table classes, re-expressed with the reader's colours:
 * the site paints pale cards on a white page, which no dark theme survives.
 */
export const BULBA_CSS = `
:root { --bp-card: color-mix(in srgb, var(--reader-fg) 7%, var(--reader-bg)); }
.infobox { float: none !important; width: auto !important; margin: 0 auto 1em; }
/* Item, trainer and encounter tables are tables nested up to three deep: one card, lines between rows only. */
table { clear: both; }
.roundy, .expandable, .toccolours { box-sizing: border-box; width: 100% !important; border-spacing: 0; border-radius: 10px; background: var(--bp-card); }
:is(.roundy, .expandable) { padding: 0 !important; }
.roundy > tbody, .expandable > tbody { display: table; width: 100%; }
:is(.roundy, .expandable) :is(td, th) { border: 0; border-top: 1px solid var(--hairline); padding-inline: 3px; background: none; }
:is(.roundy, .expandable) > tbody > tr:first-child > * { border-top: 0; }
:is(.roundy, .expandable) td:has(> table) { padding: 0; }
:is(.roundy, .expandable) table { margin: 0; } :is(.roundy, .expandable) table + br { display: none; }
:is(.roundy, .expandable) > tbody > tr > td > table { display: table; float: none; width: 100%; background: none; }
table table table :is(td, th) { border: 0 !important; padding: 1px 4px; }
figure { float: right; max-width: 45%; margin: 0 0 8px 12px; } figure img { height: auto; } figcaption { font-size: .85em; color: var(--reader-dim); text-align: center; }
h2, h3, h4 { clear: both; }
/* The reader's own header fill comes from the app's palette, unreadable when the app is light and the reader dark. */
th { background: var(--bp-card); }
.partycontainer { display: block; margin: 0 0 1em; } .partycaption { display: flex; justify-content: center; gap: 8px; align-items: center; }
.partybox { margin: 5px auto; max-width: 640px; padding: 8px; border-radius: 10px; background: var(--bp-card); text-align: center; }
.partycenter { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 5px; text-align: center; }
.partytrainer { display: grid; grid-template-columns: auto auto; justify-content: center; align-items: center; column-gap: 12px; }
.partytrainer > :first-child { grid-row: 1 / span 3; }
.partyreward { margin-inline: auto; } .partyreward br { display: none; } .partyreward > span { margin-right: .35em; }
.partyclass { font-size: 85%; } .partyname { font-size: larger; } .partygame, .partyreward { font-size: smaller; }
.partypokemongrid, .partypokemongrid2, .PKMNgrid { display: flex; flex-wrap: wrap; justify-content: center; gap: 5px; margin-top: 8px; }
.PKMNbox { display: flex; flex-flow: column; box-sizing: border-box; width: 280px; max-width: 100%; margin: 3px; padding: 5px; border: 1px solid var(--hairline); border-radius: 10px; }
.PKMNcolumns { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
.PKMNleft, .PKMNright { display: flex; flex-direction: column; justify-content: center; align-items: center; text-align: center; line-height: 1.3; }
.PKMNartbox { position: relative; } .PKMNshiny { position: absolute; right: 0; bottom: 0; }
.PKMNtypebox { display: inline-block; margin: 2px; padding: 2px 5px; border: 1px solid var(--hairline); border-radius: 3px; }
.PKMNsmall { font-size: 85%; } .PKMNlabel, .PKMNtypelabel { color: var(--reader-dim); padding-top: 4px; }
.PKMNmovegrid, .PKMNeffortgrid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 5px; }
.PKMNmovebox { display: flex; flex-wrap: wrap; justify-content: center; align-content: center; gap: 0 8px; min-height: 40px; border: 1px solid var(--hairline); border-radius: 10px; text-align: center; }
.PKMNmovename { width: 100%; }
`;

/**
 * Bulbapedia's type palette at one lightness per reader background (grey, OLED, paper), with Electric, Dark and Normal adjusted.
 * Grey and OLED carry white text, paper `PAPER_INK`: every pair is at least 4.5:1.
 */
export const TYPE_COLOURS: Record<string, readonly [grey: string, oled: string, paper: string]> = {
  Normal: ['#717470', '#717470', '#cfd1cf'],
  Fire: ['#bf000a', '#b00000', '#ff9182'],
  Water: ['#005fc5', '#0052b7', '#81d2ff'],
  Electric: ['#916d00', '#916d00', '#ffc834'],
  Grass: ['#157900', '#006d00', '#8fec7d'],
  Ice: ['#007292', '#006686', '#64e4ff'],
  Fighting: ['#ab3800', '#9d2b00', '#ffac55'],
  Poison: ['#8236b7', '#7628aa', '#f4aaff'],
  Ground: ['#8e5225', '#824618', '#ffc092'],
  Flying: ['#346795', '#285b89', '#a1d7ff'],
  Psychic: ['#b70051', '#a90046', '#ff91bc'],
  Bug: ['#5f6c00', '#546000', '#cbdd6b'],
  Rock: ['#6a6441', '#5e5936', '#d8d3ab'],
  Ghost: ['#7e507e', '#724572', '#f1bdf0'],
  Dragon: ['#4452ca', '#3b45bd', '#aac6ff'],
  Dark: ['#32233c', '#32233c', '#9a81a9'],
  Steel: ['#2e6c81', '#216175', '#9ddcf3'],
  Fairy: ['#9b229d', '#8e0d90', '#ff9bff'],
};
export const PAPER_INK = '#1b1b1a';
/** File:Pokémon_Dollar_sign.svg from Wikimedia Commons by LiliCharlie and NeonMerlin, CC BY-SA 3.0. */
const DOLLAR_SVG = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 72.5 100'><path fill-rule='evenodd' d='m 5,61 -5,0 0,10 5,0 0,6 -5,0 0,10 5,0 0,13 10,0 0,-13 38,0 0,-10 -38,0 0,-6 38,0 0,-10 -38,0 0,-6 30,0 C 60.2,55 72.5,42.7 72.5,27.5 72.5,12.3 60.2,0 45,0 L 5,0 C 4.5,25 5,47.7 5,61 Z M 15,45 45,45 C 54.7,45 62.5,37.2 62.5,27.5 62.5,17.8 54.7,10 45,10 l -30,0 z'/></svg>";
const DOLLAR = `url("data:image/svg+xml,${encodeURIComponent(DOLLAR_SVG)}") center / contain no-repeat`;
const typeVars = ([grey, oled, paper]: readonly [string, string, string]) => `--bp-grey: ${grey}; --bp-oled: ${oled}; --bp-paper: ${paper};`;
/** The frame only learns the reader background from its tokens, so each colour is picked by mixing all of one in. */
const TYPE_CSS = `
.pdollar { display: inline-block; width: .55em; height: .75em; margin-right: .08em; overflow: hidden; white-space: nowrap; text-indent: 9em; background: currentColor; -webkit-mask: ${DOLLAR}; mask: ${DOLLAR}; }
[data-type] { ${typeVars(TYPE_COLOURS.Normal!)} }
${Object.entries(TYPE_COLOURS).map(([type, colours]) => `[data-type="${type}"] { ${typeVars(colours)} }`).join('\n')}
[data-type] { background: color-mix(in srgb, var(--bp-paper) var(--reader-is-paper, 0%), color-mix(in srgb, var(--bp-oled) var(--reader-is-oled, 0%), var(--bp-grey))); color: color-mix(in srgb, ${PAPER_INK} var(--reader-is-paper, 0%), #fff); }
[data-type] a { color: inherit; text-decoration: none; }
`;

/**
 * Bulbapedia's walkthrough TemplateStyles (party and Pokémon cards) and table classes, re-expressed with the reader's colours:
 * the site paints pale cards on a white page, which no dark theme survives.
 */
export const BULBA_CSS = `
:root { --bp-card: color-mix(in srgb, var(--reader-fg) 7%, var(--reader-bg)); --bp-card2: color-mix(in srgb, var(--reader-fg) 7%, transparent); }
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
/* Compact widths (vertical screens): a float leaves too little beside it. */
@media (max-width: 599px) { figure { float: none; max-width: none; margin: 0 0 1em; } figure img { width: 100%; } }
/* Encounter and shard tables have up to nine columns. In em, so larger reader text turns compact sooner: smaller text and
   icons, and each icon above its name. */
body { container-type: inline-size; }
@container (max-width: 34em) {
  table { font-size: 85%; overflow-wrap: anywhere; } table table { font-size: 100%; }
  table :is(td, th) { min-width: 0 !important; padding-inline: 1px !important; }
  table img[width="24"] { width: 18px; height: 18px; }
  table:has(> tbody > tr > :is([width="30px"], [width="32px"]) img) tr { display: flex; flex-direction: column; align-items: center; }
  table:has(> tbody > tr > :is([width="30px"], [width="32px"]) img) td { width: auto; }
}
h2, h3, h4 { clear: both; }
/* Trainer tables: sprite beside the name, and party icons at twice their 32px so the two columns carry the same weight. */
table:has(> tbody > tr > td[colspan="3"] img) > tbody { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; column-gap: 8px; }
table:has(> tbody > tr > td[colspan="3"] img) td[width="20px"]:not(:has(img)) { display: none; }
table:has(> tbody > tr > td[rowspan="2"] > span img[width="32"]) { width: 100%; }
td[rowspan="2"] > span img[width="32"] { width: 64px; max-width: none; height: 64px; image-rendering: pixelated; }
table table table td[rowspan="2"]:has(img[width="32"]) { width: 64px; }
/* The reader's own header fill comes from the app's palette, unreadable when the app is light and the reader dark. */
th { background: var(--bp-card); }
.partycontainer { display: block; width: auto !important; margin: 0 0 1em !important; } .partycaption { display: flex; justify-content: center; gap: 8px; align-items: center; }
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
/* Rebuilt tables and boss cards (restyle.ts): grouped rows for trainers, items and bosses, a borderless grid for wild Pokémon. */
.bp-sr, .bp-hide, .bp-list tr.bp-head { display: none; }
.bp-title { margin: 1em 4px 6px; font-weight: 600; }
.bp-gym { text-align: center; } .bp-gym :is(.bp-title, .bp-list, .partycontainer) { text-align: left; }
/* Cards already read as tappable rows: no underlines, and only names keep the link colour. */
:is(.bp-list, .bp-grid) a { text-decoration: none; } :is(.bp-sub, .bp-reward, .bp-items td:nth-child(2)) a { color: inherit; }
.bp-items td:nth-child(2) a { text-decoration: underline; }
table.bp-list, table.bp-grid { width: 100%; margin: 0 0 1em; overflow: visible; font-size: 100%; line-height: 1.35; overflow-wrap: normal; }
:is(.bp-list, .bp-grid) :is(td, th) { border: 0; background: none; padding: 0; text-align: left; vertical-align: middle; }
:is(.bp-list, .bp-grid) img { max-width: none; object-fit: contain; }
div.bp-list { display: flex; flex-direction: column; gap: 2px; margin: 0 0 1em; line-height: 1.35; }
table.bp-list tbody { display: flex; flex-direction: column; gap: 2px; }
table.bp-list tbody, div.bp-list { border-radius: 20px; overflow: hidden; }
.bp-list tr, .bp-lead, .bp-row { background: var(--bp-card); padding: 6px 14px; }
.bp-list tr.bp-group, .bp-list tr.bp-note { display: block; }
.bp-list .bp-group th, .bp-list .bp-note td { display: block; }
.bp-group th, .bp-note td, .bp-sub, .bp-list small { color: var(--reader-dim); font-size: .85em; }
.bp-name { font-weight: 600; } .bp-sub b { font-weight: 400; }
.bp-trainers tr { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; }
.bp-trainers td:first-child { display: flex; flex: 1 1 11em; align-items: center; gap: 12px; }
.bp-trainers td:nth-child(2) { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 6px; margin-left: auto; }
.bp-trainers td:first-child > img:first-child, .bp-lead > img { width: 52px; height: 52px; border-radius: 50%; background: var(--bp-card2); image-rendering: pixelated; }
.bp-trainers td:first-child > img:first-child { flex: none; }
.bp-trainers td:first-child > div { min-width: 0; }
.bp-chip { display: flex; align-items: center; gap: 4px; padding: 2px 12px 2px 4px; border-radius: 999px; background: var(--bp-card2); font-size: .85em; }
.bp-chip > a, .bp-who > a { display: flex; flex: none; }
.bp-chip img { width: 36px; height: 36px; image-rendering: pixelated; }
.bp-chip > div > small { display: block; color: var(--reader-dim); } .bp-chip small { font-size: 1em; }
.bp-items tr:not([class]) { display: grid; grid-template-columns: 44px 1fr auto; align-items: center; column-gap: 12px; min-height: 44px; }
.bp-items td:first-child { display: contents; }
.bp-items td:first-child > img { grid-area: 1 / 1 / span 2; box-sizing: border-box; width: 44px; height: 44px; padding: 8px; border-radius: 50%; background: var(--bp-card2); image-rendering: pixelated; }
.bp-items td:first-child > b { grid-area: 1 / 2; }
.bp-items td:nth-child(2) { grid-area: 2 / 2; color: var(--reader-dim); font-size: .85em; }
.bp-items td:nth-child(3) { grid-area: 1 / 3 / span 2; font-size: .85em; }
.bp-facts tr:not([class]) { display: grid; grid-template-columns: minmax(0, 10em) minmax(0, 1fr); align-content: center; align-items: center; column-gap: 12px; min-height: 44px; }
.bp-facts td:first-child { grid-area: 1 / 1 / span 4; font-weight: 600; }
.bp-facts td:not(:first-child) { grid-column: 2; font-size: .85em; }
.bp-facts td[data-label]::before { content: attr(data-label) ": "; color: var(--reader-dim); }
.bp-facts img { margin-right: 4px; vertical-align: middle; }
.bp-facts a:has(.pdollar) { color: inherit; }
.bp-facts [data-type] { display: inline-block; margin-right: 4px; padding: 0 8px; border-radius: 999px; font-size: .75em; }
table.bp-grid { display: table; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.bp-grid :is(td, th) { padding: 3px 4px; text-align: center; border-bottom: 1px solid var(--bp-card2); height: 38px; }
.bp-grid .bp-head th { height: auto; color: var(--reader-dim); font-size: .7em; letter-spacing: .06em; text-transform: uppercase; }
.bp-grid :is(.bp-head th:first-child, td.bp-mon, .bp-group th, .bp-note td) { text-align: left; }
.bp-grid .bp-group th { height: auto; padding-top: 10px; font-weight: 600; }
.bp-mon > img, .bp-mon > a > img { width: 38px; height: 38px; margin-right: 8px; vertical-align: middle; image-rendering: pixelated; }
.bp-mon > div { display: inline-block; vertical-align: middle; }
.bp-mon small { display: block; color: var(--reader-dim); font-size: .75em; }
.bp-rate { display: block; box-sizing: border-box; min-width: 3.2em; padding: 4px 2px; border-radius: 8px; background: color-mix(in srgb, var(--reader-link) min(var(--p, 0) * 1.6%, 40%), transparent); }
.bp-none { font-size: 0; opacity: .35; } .bp-none::after { content: "–"; font-size: 17px; }
/* A list of weathers takes what the other columns leave, not the other way round. */
.bp-grid:has(.bp-rates) :is(th, td:not(.bp-rates, [colspan])) { white-space: nowrap; }
.bp-rates > div { display: inline-block; margin: 1px 2px; } .bp-rates .bp-rate { padding-inline: 6px; font-size: .85em; }
.bp-lead { display: flex; align-items: center; gap: 12px; background: color-mix(in srgb, var(--reader-link) 14%, var(--reader-bg)); }
.bp-lead > div { min-width: 0; } .bp-lead .bp-name { font-size: 1.25em; }
.bp-reward { margin-left: auto; text-align: right; } .bp-reward::after { content: "reward"; display: block; color: var(--reader-dim); font-size: .8em; }
.bp-row { display: grid; grid-template-columns: minmax(0, 11.5em) minmax(0, 1fr); align-items: center; gap: 8px 10px; }
.bp-who { display: flex; align-items: center; gap: 8px; } .bp-who > img, .bp-who > a > img { width: 56px; height: 56px; flex: none; } .bp-who > div { min-width: 0; }
.bp-row .bp-name { font-size: .95em; } .bp-who .bp-sub { font-size: .75em; }
.bp-who .PKMNlevel { color: var(--reader-dim); font-size: .8em; }
.bp-types { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 2px; } .bp-types > div { text-transform: capitalize; padding: 0 8px; border-radius: 999px; font-size: .7em; font-weight: 600; }
.bp-moves { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px; align-self: center; }
.bp-move { padding: 3px 10px; border-radius: 12px; font-size: .78em; }
.bp-move .bp-sub { color: inherit; font-size: .8em; }
@container (max-width: 34em) {
  .bp-row { grid-template-columns: minmax(0, 1fr); }
  .bp-list tr, .bp-lead, .bp-row { padding-inline: 10px; }
  .bp-mon > img, .bp-mon > a > img { width: 30px; height: 30px; margin-right: 4px; }
  .bp-grid :is(td, th) { padding-inline: 2px; }
  .bp-grid .bp-head th { letter-spacing: 0; }
}
/* A vertical screen: up to four rate columns leave no room beside the sprite, so it goes above the name. */
@container (max-width: 26em) {
  table.bp-grid { font-size: 85%; overflow-wrap: anywhere; }
  .bp-mon > img, .bp-mon > a > img { display: block; margin: 0; }
  .bp-rate { min-width: 0; padding-inline: 0; }
  .bp-none::after { font-size: 1rem; }
}
${TYPE_CSS}`;

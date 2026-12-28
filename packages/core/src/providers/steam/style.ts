/** Steam's guide markup is styled `div`s (tables included), so without this a table reads as a column of loose lines. */
export const STEAM_CSS = `
.floatLeft { float: left; margin: 0 12px 8px 0; } .floatRight { float: right; margin: 0 0 8px 12px; } .sizeThumb { max-width: 40%; }
.sizeFull.inline { display: block; margin: 0 0 8px; }
h2, h3, h4 { clear: both; margin: 1em 0 .4em; }
.bb_code, .bb_blockquote { display: flow-root; margin: 0 0 1em; padding: 8px 12px; border-radius: 10px; background: var(--reader-code-bg); }
.bb_table { display: table; max-width: 100%; margin: 0 0 1em; border-collapse: collapse; }
.bb_table_tr { display: table-row; } .bb_table_th, .bb_table_td { display: table-cell; padding: 4px 6px; border: 1px solid var(--hairline); vertical-align: top; }
.bb_table_th { font-weight: bold; background: var(--surface-sel); }
`;

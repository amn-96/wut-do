/** The guide frame's base styles, apart from the component so the layout test renders pages as the app does. */
export const frameCss = (fontSize: number) => `
  body { margin: 0; padding: 4px 2px; font: ${fontSize}px/var(--reader-lh-prose, 1.55) system-ui, sans-serif; background: var(--reader-bg); color: var(--reader-fg); overflow: hidden; }
  a { color: var(--reader-link); } img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; display: block; max-width: 100%; overflow-x: auto; margin: 0 0 1em; }
  th, td { border: 1px solid var(--hairline); padding: 4px 6px; vertical-align: top; } th { background: var(--surface-sel); }
  pre { overflow-x: auto; background: var(--reader-code-bg); padding: 8px; font-size: 0.8em; border-radius: 10px; }
  .gs-page-title { font-size: 1.4em; border-bottom: 1px solid var(--hairline); padding-bottom: 4px; margin-top: 1.5em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .gs-page:first-child .gs-page-title { margin-top: 0; }
  .thumb, .thumbinner { max-width: 100%; } .alert { border-left: 3px solid var(--reader-dim); padding: 4px 10px; margin: 0 0 1em; }
  .gs-spoiler:not(.gs-shown) { background: var(--surface-sel); color: transparent !important; border-radius: 3px; cursor: pointer; }
  .gs-spoiler:not(.gs-shown) * { visibility: hidden; }
  .gs-pending { overflow: hidden; }
  mark.gs-hit { background: var(--reader-hit); color: inherit; } mark.gs-hit.gs-cur { background: var(--reader-hit-cur); color: var(--reader-on-hit-cur); }`;

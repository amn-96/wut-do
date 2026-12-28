import type { SVGProps } from 'react';

const STROKE = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** WutDo's own glyphs on the Material Symbols 24px grid (sources in docs/branding). */
const CUSTOM: Record<string, SVGProps<SVGPathElement>> = {
  wutdo_logo: { fill: 'currentColor', shapeRendering: 'crispEdges', d: 'M11 3h2v19h-2zM3 6h8v4H3zM2 7h1v2H2zM13 13h8v4h-8zM21 14h1v2h-1z' },
  /** Reader margins: edge lines with arrows pointing in. */
  wutdo_margins: { ...STROKE, d: 'M3 4v16M21 4v16M6 12h5M9 10l2 2-2 2M18 12h-5M15 10l-2 2 2 2' },
  /** Search by meaning: a magnifier with a sparkle. */
  wutdo_ai_search: { ...STROKE, d: 'M11 5a6 6 0 1 0 5.7 7.8M14.6 15.6 20 21M18 2.5c.4 2.4 1.1 3.1 3.5 3.5-2.4.4-3.1 1.1-3.5 3.5-.4-2.4-1.1-3.1-3.5-3.5 2.4-.4 3.1-1.1 3.5-3.5z' },
  /** Clear search data: a trash can with the same sparkle. */
  wutdo_ai_delete: { ...STROKE, d: 'M3 8h9M6.5 8V5H11M5 8v11a2 2 0 0 0 2 2h7a2 2 0 0 0 2-2v-6M8.8 12v5M12.3 12v5M18 2.5c.4 2.4 1.1 3.1 3.5 3.5-2.4.4-3.1 1.1-3.5 3.5-.4-2.4-1.1-3.1-3.5-3.5 2.4-.4 3.1-1.1 3.5-3.5z' },
  wutdo_signpost: { ...STROKE, d: 'M12 3v18M8.5 21h7M12 5H6.5L4 7.5 6.5 10H12M12 13h5.5l2.5 2.5-2.5 2.5H12' },
};

/** Material Symbols Rounded ligature icon (font bundled with the app, no network), or one of the CUSTOM glyphs. */
export const Icon = ({ name }: { name: string }) => (
  <span className="material-symbols-rounded" aria-hidden="true">
    {CUSTOM[name] ? <svg width="1em" height="1em" viewBox="0 0 24 24" style={{ display: 'block' }}><path {...CUSTOM[name]} /></svg> : name}
  </span>
);

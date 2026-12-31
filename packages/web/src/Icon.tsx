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
  /** Not ours: a Pokédex from icon-icons.com. */
  pokedex: { fill: 'currentColor', d: 'M19.5,0h-15C4.2236328,0,4,0.2236328,4,0.5v23C4,23.7763672,4.2236328,24,4.5,24h15 c0.2763672,0,0.5-0.2236328,0.5-0.5v-23C20,0.2236328,19.7763672,0,19.5,0z M19,7v1h-1v12h1v1h-1v2h-1V5h-2.2573242 c-0.6674805,0-1.2954102,0.2597656-1.7680664,0.7324219l-1.2421875,1.2421875C11.0708008,7.6357422,10.1918945,8,9.2573242,8H5V7 h4.2573242c0.6674805,0,1.2954102-0.2597656,1.7680664-0.7324219l1.2421875-1.2421875 C12.9291992,4.3642578,13.8081055,4,14.7426758,4H19v1h-1v2H19z M6,15.5v-2c0-0.2021484,0.121582-0.3847656,0.3085938-0.4619141 c0.1875-0.0751953,0.4018555-0.0351563,0.5449219,0.1083984l1,1c0.1953125,0.1953125,0.1953125,0.5117188,0,0.7070313l-1,1 C6.7578125,15.9492188,6.6298828,16,6.5,16c-0.0644531,0-0.1293945-0.0126953-0.1914063-0.0380859 C6.121582,15.8847656,6,15.7021484,6,15.5z M9,21.5C9,21.2236328,9.2236328,21,9.5,21h5c0.2763672,0,0.5,0.2236328,0.5,0.5 S14.7763672,22,14.5,22h-5C9.2236328,22,9,21.7763672,9,21.5z M16,2.5C16,2.776123,15.776123,3,15.5,3S15,2.776123,15,2.5 C15,2.2238159,15.223877,2,15.5,2S16,2.2238159,16,2.5z M14,2.5C14,2.776123,13.776123,3,13.5,3S13,2.776123,13,2.5 C13,2.2238159,13.223877,2,13.5,2S14,2.2238159,14,2.5z M12,2.5C12,2.776123,11.776123,3,11.5,3S11,2.776123,11,2.5 C11,2.2238159,11.223877,2,11.5,2S12,2.2238159,12,2.5z M10,4c0,1.1025391-0.8969727,2-2,2S6,5.1025391,6,4s0.8969727-2,2-2 S10,2.8974609,10,4z' },
  wutdo_signpost: { ...STROKE, d: 'M12 3v18M8.5 21h7M12 5H6.5L4 7.5 6.5 10H12M12 13h5.5l2.5 2.5-2.5 2.5H12' },
};

/** Material Symbols Rounded ligature icon (font bundled with the app, no network), or one of the CUSTOM glyphs. */
export const Icon = ({ name }: { name: string }) => (
  <span className="material-symbols-rounded" aria-hidden="true">
    {CUSTOM[name] ? <svg width="1em" height="1em" viewBox="0 0 24 24" style={{ display: 'block' }}><path {...CUSTOM[name]} /></svg> : name}
  </span>
);

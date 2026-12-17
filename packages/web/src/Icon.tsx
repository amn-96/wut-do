/** WutDo's own glyphs, drawn on the Material Symbols 24px grid at the same stroke weight so they sit among them. */
const CUSTOM: Record<string, string> = {
  wutdo_signpost: 'M12 3v18M8.5 21h7M12 5H6.5L4 7.5 6.5 10H12M12 13h5.5l2.5 2.5-2.5 2.5H12',
};

/** Material Symbols Rounded ligature icon (font bundled with the app, no network), or one of the CUSTOM glyphs. */
export const Icon = ({ name }: { name: string }) => (
  <span className="material-symbols-rounded" aria-hidden="true">
    {CUSTOM[name] ? (
      <svg width="1em" height="1em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block' }}>
        <path d={CUSTOM[name]} />
      </svg>
    ) : name}
  </span>
);

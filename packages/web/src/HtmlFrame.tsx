import { type RefObject, useEffect, useRef } from 'react';

const css = (fontSize: number) => `
  body { margin: 0; padding: 4px 2px; font: ${fontSize}px/1.55 system-ui, sans-serif; background: #0e0e10; color: #e6e6e6; overflow: hidden; }
  a { color: #8ab4ff; } img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; display: block; max-width: 100%; overflow-x: auto; margin: 0 0 1em; }
  th, td { border: 1px solid #333; padding: 4px 6px; vertical-align: top; } th { background: #1d1d22; }
  pre { overflow-x: auto; background: #18181b; padding: 8px; font-size: 0.8em; }
  .gs-page-title { font-size: 1.4em; border-bottom: 1px solid #333; padding-bottom: 4px; margin-top: 1.5em; }
  .gs-page:first-child .gs-page-title { margin-top: 0; }
  .thumb, .thumbinner { max-width: 100%; } .alert { border-left: 3px solid #555; padding: 4px 10px; margin: 0 0 1em; }`;

/**
 * Untrusted site HTML in a sandboxed iframe: scripts never run (no allow-scripts). allow-same-origin lets this component size the
 * frame to its content (so the page scrolls as one) and intercept link clicks. External links open in a new tab.
 */
export function HtmlFrame({ html, fontSize, onLink, frameRef }: {
  html: string;
  fontSize: number;
  /** Return true when the reader handled the link (in-guide navigation). */
  onLink?: (href: string) => boolean;
  frameRef?: RefObject<HTMLIFrameElement | null>;
}) {
  const own = useRef<HTMLIFrameElement>(null);
  const ref = frameRef ?? own;
  const onLinkRef = useRef(onLink);
  onLinkRef.current = onLink;

  useEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    const fit = () => { const d = frame.contentDocument; if (d?.documentElement) frame.style.height = `${d.documentElement.scrollHeight}px`; };
    const wire = () => {
      const d = frame.contentDocument;
      if (!d) return;
      fit();
      d.addEventListener('load', fit, true); // late images
      d.addEventListener('click', (e) => {
        const a = (e.target as Element | null)?.closest?.('a[href]');
        const href = a?.getAttribute('href');
        if (!href) return;
        if (href.startsWith('#')) { e.preventDefault(); d.getElementById(decodeURIComponent(href.slice(1)))?.scrollIntoView(); return; }
        if (onLinkRef.current?.(href)) e.preventDefault();
      });
    };
    frame.addEventListener('load', wire);
    window.addEventListener('resize', fit);
    return () => { frame.removeEventListener('load', wire); window.removeEventListener('resize', fit); };
  }, [ref, html]);

  return (
    <iframe
      ref={ref}
      className="html-guide"
      sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
      srcDoc={`<!doctype html><meta charset="utf-8"><base target="_blank"><style>${css(fontSize)}</style>${html}`}
      title="guide"
    />
  );
}

/** Scroll the window so an element inside the frame is at the top (below the sticky bar). */
export function scrollToInFrame(frame: HTMLIFrameElement | null, el: Element | null | undefined, offset = 48) {
  if (!frame || !el) return;
  const top = frame.getBoundingClientRect().top + window.scrollY + el.getBoundingClientRect().top - offset;
  window.scrollTo({ top });
}

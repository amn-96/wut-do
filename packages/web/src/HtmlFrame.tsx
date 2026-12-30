import { localizeImages } from '@wutdo/core';
import { Browser } from '@capacitor/browser';
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Lightbox } from './Lightbox';
import { Sheet } from './Sheet';
import { TAP_EVENT } from './ReaderBar';
import { type Filler, createFiller, sectionAt } from './fill';
import { FRAME_READY } from './transition';

const TOKENS = ['--reader-bg', '--reader-fg', '--reader-dim', '--reader-code-bg', '--reader-hit', '--reader-hit-cur', '--reader-on-hit-cur', '--reader-link', '--hairline', '--surface-sel'];

/** The frame is its own document, so the reader tokens are copied in as resolved values. */
const readTokens = () => {
  const style = getComputedStyle(document.documentElement);
  return TOKENS.map((t) => `${t}: ${style.getPropertyValue(t).trim()};`).join(' ');
};

const tokenCss = () => `:root { ${readTokens()} }`;

/**
 * WebKit drops the parent's own listeners in a frame without `allow-scripts` (webkit.org/b/218086), which would kill links and taps.
 * The frame's CSP keeps guide scripts from running there.
 */
const SANDBOX = navigator.vendor.startsWith('Apple') ? 'allow-same-origin allow-scripts' : 'allow-same-origin';
const NO_SCRIPTS = `<meta http-equiv="Content-Security-Policy" content="script-src 'none'">`;

const css = (fontSize: number) => `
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

const SIZED_IMG = /<img\b(?=[^>]*\swidth=)(?=[^>]*\sheight=)[^>]*>/gi;
/** Images start loading this far (px) before they scroll into view. */
const LAZY_MARGIN = 1500;

/**
 * `loading="lazy"` is ignored in a document with scripts disabled, which the sandboxed frame is, so images that reserve their box
 * (width and height) wait in `data-src` until `lazyLoad` sees them near the viewport, and decode off the main thread.
 */
const deferImages = (html: string) => html.replace(SIZED_IMG, (tag) => tag.replace(/\ssrc=/i, ' decoding="async" data-src='));

/**
 * Gives pending images their `src` as they approach the screen. The observer lives in the parent: the frame has no script.
 * Its first pass only runs after the screen change, so images already in range load at once, while a change is still held back.
 * `observe` adds images of a section filled in later.
 */
function lazyLoad(frame: HTMLIFrameElement, d: Document, local: (url: string) => string | undefined) {
  const load = (img: HTMLImageElement) => {
    img.src = local(img.dataset.src!) ?? img.dataset.src!;
    img.removeAttribute('data-src');
  };
  const io = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      load(entry.target as HTMLImageElement);
      io.unobserve(entry.target);
    }
  }, { rootMargin: `${LAZY_MARGIN}px 0px` });
  const frameTop = frame.getBoundingClientRect().top;
  d.querySelectorAll<HTMLImageElement>('img[data-src]').forEach((img) => {
    const box = img.getBoundingClientRect();
    if (frameTop + box.bottom > -LAZY_MARGIN && frameTop + box.top < innerHeight + LAZY_MARGIN) load(img);
    else io.observe(img);
  });
  return {
    observe: (root: ParentNode) => root.querySelectorAll('img[data-src]').forEach((img) => io.observe(img)),
    disconnect: () => io.disconnect(),
  };
}
/** Smaller images are icons (hearts, bullets), not figures worth enlarging. */
const MIN_ZOOMABLE_PX = 96;

/** Find an in-document link target: `id`, or the legacy `<a name>` many guides use. */
export const findAnchor = (d: Document, raw: string) => {
  const name = decodeURIComponent(raw);
  return d.getElementById(name) ?? d.querySelector(`[name="${CSS.escape(name)}"]`);
};

/**
 * Guide HTML is authored for white pages (black/maroon/navy text, pale cell backgrounds). For the dark reader, flip the lightness
 * of inline colors that would lack contrast, keeping their hue, so authors' color coding survives.
 */
function adaptColors(root: ParentNode) {
  const colored = root.querySelectorAll<HTMLElement>('[style*="color"], font[color], [bgcolor]');
  // Starts from the authored style each time, so a theme switch does not flip an already flipped color.
  colored.forEach((el) => {
    if (el.dataset.gsStyle === undefined) el.dataset.gsStyle = el.getAttribute('style') ?? '';
    else el.setAttribute('style', el.dataset.gsStyle);
  });
  const bg = toRgb(getComputedStyle(document.documentElement).getPropertyValue('--reader-bg').trim());
  if (bg && rgbToHsl(...bg)[2] > 0.5) return; // light reader: the authors' colors already fit
  colored.forEach((el) => {
    const fg = el.style.color || el.getAttribute('color');
    if (fg) el.style.color = flip(fg, (l) => (l < 0.6 ? Math.max(1 - l, 0.65) : l));
    const bg = el.style.backgroundColor || el.getAttribute('bgcolor');
    if (bg) el.style.backgroundColor = flip(bg, (l) => (l > 0.35 ? Math.min(1 - l, 0.3) : l));
  });
}

function flip(css: string, fix: (l: number) => number): string {
  const rgb = toRgb(css);
  if (!rgb) return css;
  const [h, s, l] = rgbToHsl(...rgb);
  return `hsl(${Math.round(h * 360)} ${Math.round(s * 100)}% ${Math.round(fix(l) * 100)}%)`;
}

function toRgb(css: string): [number, number, number] | null {
  const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  const hex = css.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!hex) return css.trim() === 'black' ? [0, 0, 0] : css.trim() === 'white' ? [255, 255, 255] : null;
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
  return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : max === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return [h, s, l];
}

/**
 * Untrusted site HTML in a sandboxed iframe: scripts never run (see `SANDBOX`). allow-same-origin lets this component size the
 * frame to its content (so the page scrolls as one) and intercept link clicks. External links ask first, then open in the system browser (a Custom Tab on Android).
 */
export function HtmlFrame({ html, bodies, local, css: providerCss, fontSize, onLink, onReady, frameRef, fillRef }: {
  html: string;
  /** Scroll mode: the HTML of each page section by index. Sections of `html` that are empty `gs-pending` placeholders are filled from these after the frame is ready. */
  bodies?: string[];
  /** Saved copy of an image by its original URL. Looked up as an image nears the screen, since making a blob URL costs ~2 ms. */
  local: (url: string) => string | undefined;
  /** The guide provider's stylesheet (`ViewDoc.css`). */
  css?: string;
  fontSize: number;
  /** Return true when the reader handled the link (in-guide navigation). */
  onLink?: (href: string) => boolean;
  /** Called with the frame's document once it has loaded and been adapted. */
  onReady?: (doc: Document) => void;
  frameRef?: RefObject<HTMLIFrameElement | null>;
  fillRef?: RefObject<Filler | null>;
}) {
  const own = useRef<HTMLIFrameElement>(null);
  const ref = frameRef ?? own;
  const onLinkRef = useRef(onLink);
  onLinkRef.current = onLink;
  const localRef = useRef(local);
  localRef.current = local;
  const onReadyRef = useRef(onReady);
  onReadyRef.current = onReady;
  const bodiesRef = useRef(bodies);
  bodiesRef.current = bodies;
  // Font size is applied in place (below), so changing it does not reload the frame and lose find marks or position.
  const font = useRef(fontSize);
  const [zoomed, setZoomed] = useState<{ src: string; alt: string }>();
  const [external, setExternal] = useState<URL>();
  const srcDoc = useMemo(() => `<!doctype html><meta charset="utf-8">${NO_SCRIPTS}<style id="gs-tokens">${tokenCss()}</style><style>${css(font.current)}</style>${providerCss ? `<style>${providerCss}</style>` : ''}${localizeImages(deferImages(html), local)}`, [html, local, providerCss]);

  useEffect(() => {
    const frame = ref.current;
    const d = frame?.contentDocument;
    if (font.current === fontSize || !frame || !d?.body) { font.current = fontSize; return; }
    font.current = fontSize;
    const sections = Array.from(d.querySelectorAll<HTMLElement>('section.gs-page'));
    const section = sections.length ? sections[sectionAt(sections, stickyOffset() - frame.getBoundingClientRect().top)] : undefined;
    const frac = fracInFrame(frame, section);
    d.body.style.fontSize = `${fontSize}px`;
    fillRef?.current?.calibrate();
    frame.style.height = `${d.documentElement.scrollHeight}px`;
    if (frac > 0) scrollToFrac(frame, frac, section);
  }, [fontSize, ref, fillRef]);

  useEffect(() => {
    const theme = new MutationObserver(() => {
      const d = ref.current?.contentDocument;
      const tokens = d?.getElementById('gs-tokens');
      if (!d || !tokens || tokens.textContent === tokenCss()) return;
      tokens.textContent = tokenCss();
      adaptColors(d);
    });
    theme.observe(document.documentElement, { attributes: true });
    return () => theme.disconnect();
  }, [ref]);

  // Layout effect: WebKit fires the frame's load before passive effects run.
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!frame) return;
    let lazy: ReturnType<typeof lazyLoad> | undefined;
    let filler: Filler | undefined;
    const fit = () => {
      const d = frame.contentDocument;
      if (!d?.documentElement) return;
      // Dead hotlinks (common in old guides) keep their width/height box; drop them instead of leaving gaps.
      d.querySelectorAll<HTMLImageElement>('img:not([data-src])').forEach((i) => { if (i.complete && !i.naturalWidth) i.style.display = 'none'; });
      frame.style.height = `${d.documentElement.scrollHeight}px`;
    };
    const wire = () => {
      const d = frame.contentDocument;
      if (!d || !frame.srcdoc) return;
      if (d.body) d.body.style.fontSize = `${font.current}px`; // in case it changed while loading
      adaptColors(d);
      lazy?.disconnect();
      filler?.stop();
      filler = bodiesRef.current && createFiller(d, bodiesRef.current, {
        prepare: (pageHtml) => localizeImages(deferImages(pageHtml), localRef.current),
        readingY: () => stickyOffset() - frame.getBoundingClientRect().top,
        filled: (section, shift) => {
          adaptColors(section);
          lazy?.observe(section);
          fit();
          if (shift) window.scrollBy(0, shift);
        },
      });
      if (fillRef) fillRef.current = filler ?? null;
      filler?.calibrate();
      fit();
      onReadyRef.current?.(d);
      lazy = lazyLoad(frame, d, localRef.current);
      window.dispatchEvent(new Event(FRAME_READY));
      d.addEventListener('load', fit, true); // late images
      // Touches in the frame never reach the window, where the reader bar and idle timer listen for them.
      d.addEventListener('touchstart', () => window.dispatchEvent(new Event('touchstart')), { passive: true });
      d.addEventListener('click', (e) => {
        const spoiler = (e.target as Element | null)?.closest?.('.gs-spoiler:not(.gs-shown)');
        if (spoiler) { e.preventDefault(); spoiler.classList.add('gs-shown'); return; }
        const target = e.target as Element | null;
        const figure = target?.closest?.('img');
        if (figure && !figure.closest('a[href]') && figure.naturalWidth >= MIN_ZOOMABLE_PX) { setZoomed({ src: figure.currentSrc || figure.src, alt: figure.alt }); return; }
        const a = target?.closest?.('a[href]');
        const href = a?.getAttribute('href');
        if (!href) { window.dispatchEvent(new Event(TAP_EVENT)); return; }
        if (href.startsWith('#')) {
          e.preventDefault();
          filler?.ensureAnchor(decodeURIComponent(href.slice(1)));
          scrollToInFrame(frame, findAnchor(d, href.slice(1)));
          return;
        }
        e.preventDefault();
        if (onLinkRef.current?.(href)) return;
        const url = new URL((a as HTMLAnchorElement).href);
        if (/^https?:$/.test(url.protocol)) setExternal(url);
      });
    };
    frame.addEventListener('load', wire);
    window.addEventListener('resize', fit);
    return () => { frame.removeEventListener('load', wire); window.removeEventListener('resize', fit); lazy?.disconnect(); filler?.stop(); };
  }, [ref, html]);

  return (
    <>
      <iframe ref={ref} className="html-guide" sandbox={SANDBOX} srcDoc={srcDoc} title="guide" />
      {external && (
        <Sheet popup title="Open link?" onClose={() => setExternal(undefined)}>
          {(close) => <>
            <p><strong>{external.host}</strong>{external.pathname}{external.search}</p>
            <div className="menu-actions">
              <button className="tonal" onClick={() => close()}>Cancel</button>
              <button className="tonal on" onClick={() => { Browser.open({ url: external.href }); setExternal(undefined); }}>Open</button>
            </div>
          </>}
        </Sheet>
      )}
      {zoomed && <Lightbox {...zoomed} onClose={() => setZoomed(undefined)} />}
    </>
  );
}

/** Height of the overlaid reader bar, shown or not, so positions never depend on it. */
export const barHeight = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h'));
/** Where jump targets land: just below the bar rather than under it. */
export const stickyOffset = () => barHeight() + 8;

const frameTop = (frame: HTMLIFrameElement) => frame.getBoundingClientRect().top + window.scrollY;

/** How far through `el` (or the whole frame) the top of the reading area is, 0..1. For saving a position that survives reflow. */
export function fracInFrame(frame: HTMLIFrameElement | null, el?: HTMLElement | null): number {
  if (!frame) return 0;
  const y = window.scrollY + stickyOffset() - frameTop(frame) - (el?.offsetTop ?? 0);
  const h = el ? el.offsetHeight : frame.offsetHeight;
  return h ? Math.min(1, Math.max(0, y / h)) : 0;
}

/** Inverse of fracInFrame: scroll so the reading area starts `frac` of the way through `el` (or the whole frame). */
export function scrollToFrac(frame: HTMLIFrameElement | null, frac: number, el?: HTMLElement | null) {
  if (!frame) return;
  const h = el ? el.offsetHeight : frame.offsetHeight;
  window.scrollTo({ top: frameTop(frame) + (el?.offsetTop ?? 0) + frac * h - stickyOffset() });
}

/** Scroll the window so an element inside the frame is at the top (below the sticky bars). */
export function scrollToInFrame(frame: HTMLIFrameElement | null, el: Element | null | undefined, offset = stickyOffset()) {
  if (!frame || !el) return;
  const top = frame.getBoundingClientRect().top + window.scrollY + el.getBoundingClientRect().top - offset;
  window.scrollTo({ top });
}

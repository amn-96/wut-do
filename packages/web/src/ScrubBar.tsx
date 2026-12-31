import { lastAtOrBefore } from '@wutdo/core';
import { type CSSProperties, type RefObject, useEffect, useRef } from 'react';
import { setNativeScrollbar } from './scrollbar';
import type { Settings } from './settings';

/** Chapter starts for the scrub bar's ticks. `offsets` returns window scrollY values (read from layout, so they track images loading in). */
export interface Chapters { labels: string[]; offsets: () => number[] }

const THUMB_PX = 48;
const MAGNET_PX = 4; // a chapter start pulls the thumb in from this far; no hard snap, so fine positioning in a long chapter still works
const BUBBLE_PX = 52;

/** What scrolls: an element's own box, or else the page. */
type Target = RefObject<HTMLElement | null> | undefined;
const scroller = (target: Target) => target?.current ?? document.documentElement;

/** Largest scrollTop, kept current by a ResizeObserver: reading scrollHeight inside a scroll handler would force a layout every frame. */
export function useMaxScroll(onMeasure?: () => void, target?: Target) {
  const max = useRef(0);
  const notify = useRef(onMeasure);
  notify.current = onMeasure;
  useEffect(() => {
    const box = scroller(target);
    const measure = () => { max.current = box.scrollHeight - (target ? box.clientHeight : innerHeight); notify.current?.(); };
    measure();
    const observer = new ResizeObserver(measure);
    // A scrolling element keeps its size as its content grows, so the content is watched too.
    for (const watched of target ? [box, box.firstElementChild!] : [document.body]) observer.observe(watched);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  return max;
}

const SCRUBBING = 'data-scrubbing';
/** True while a scrub drag is in progress: position tracking reads layout, so readers skip it until release (ScrubBar then sends one scroll event). */
export const scrubbing = () => document.documentElement.hasAttribute(SCRUBBING);

/**
 * A scroll thumb the finger can actually grab, on the options panel's side, in place of the page's own scrollbar, with a tick per chapter when the reader has a
 * contents list. Holding it shows a bubble with the chapter and percent. Everything per frame is a direct transform or text write
 * from a ref, never React state, so a drag costs the scroll itself and nothing else.
 * With `scrollOnRelease` (Low Performance Mode) the page stays put during the drag and jumps once when the finger lifts.
 * It scrolls the page, or `target`. Where there is nothing to scroll it is not shown.
 */
export function ScrubBar({ side, hidden, scrollOnRelease, chapters, target, labelAt }: { side: Settings['scrollbarSide']; hidden: boolean; scrollOnRelease: boolean; chapters?: Chapters; target?: Target;
  /** What the bubble says about a scroll position, where there are no chapters; the percent otherwise. */
  labelAt?: (top: number, box: HTMLElement) => string | undefined }) {
  const root = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const ticks = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLElement>(null);
  const sub = useRef<HTMLElement>(null);
  const fracs = useRef<number[]>([]); // chapter starts as fractions of the scroll range
  const span = useRef(0); // thumb travel in px
  const drag = useRef<{ top: number; grab: number } | null>(null);
  const pointerY = useRef(0);
  const frame = useRef(0);
  const shown = useRef({ head: '', sub: '' });
  const latest = useRef(chapters);
  latest.current = chapters;
  const maxScroll = useMaxScroll(() => place(), target);

  useEffect(() => {
    // An element's own scrollbar is hidden by CSS.
    if (target) return;
    setNativeScrollbar(false);
    return () => setNativeScrollbar(true);
  }, []);

  const frac = () => (maxScroll.current > 0 ? Math.min(1, scroller(target).scrollTop / maxScroll.current) : 0);

  const paint = (f: number) => {
    thumb.current!.style.transform = `translateY(${f * span.current}px)`;
    if (!drag.current) return;
    const k = lastAtOrBefore(fracs.current, f);
    const labels = latest.current?.labels;
    const pct = `${Math.round(f * 100)}%`;
    const text = labels ? { head: k < 0 ? 'Start' : `${k + 1} · ${labels[k]}`, sub: `Chapter ${k + 1} of ${labels.length} · ${pct}` } : { head: labelAt?.(f * maxScroll.current, scroller(target)) ?? pct, sub: '' };
    if (text.head !== shown.current.head) head.current!.textContent = shown.current.head = text.head;
    if (text.sub !== shown.current.sub) sub.current!.textContent = shown.current.sub = text.sub;
    bubble.current!.style.transform = `translateY(${Math.min(span.current + THUMB_PX - BUBBLE_PX, Math.max(0, f * span.current + (THUMB_PX - BUBBLE_PX) / 2))}px)`;
  };

  const place = () => {
    root.current!.style.visibility = maxScroll.current > 0 ? '' : 'hidden';
    span.current = rail.current!.clientHeight - THUMB_PX;
    const offsets = latest.current?.offsets() ?? [];
    if (offsets.length === (latest.current?.labels.length ?? 0)) {
      fracs.current = offsets.map((px) => (maxScroll.current > 0 ? Math.min(1, px / maxScroll.current) : 0));
      fracs.current.forEach((f, i) => { (ticks.current!.children[i] as HTMLElement).style.transform = `translateY(${f * span.current}px)`; });
    }
    if (!drag.current) paint(frac());
  };
  useEffect(place, [chapters?.labels]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const onScroll = () => {
      if (drag.current) return;
      cancelAnimationFrame(frame.current);
      frame.current = requestAnimationFrame(() => paint(frac()));
    };
    const source = target?.current ?? window;
    source.addEventListener('scroll', onScroll, { passive: true });
    return () => { source.removeEventListener('scroll', onScroll); cancelAnimationFrame(frame.current); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const draggedFrac = () => {
    const { top, grab } = drag.current!;
    let f = Math.min(1, Math.max(0, (pointerY.current - top - grab) / span.current));
    const at = lastAtOrBefore(fracs.current, f);
    for (const k of [at, at + 1]) {
      const start = fracs.current[k];
      if (start !== undefined && Math.abs(start - f) * span.current < MAGNET_PX) f = start;
    }
    return f;
  };
  const scrollToFrac = (f: number) => scroller(target).scrollTo({ top: f * maxScroll.current, behavior: 'instant' });
  const move = () => {
    const f = draggedFrac();
    if (!scrollOnRelease) scrollToFrac(f);
    paint(f);
  };
  const schedule = (y: number) => {
    pointerY.current = y;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(move);
  };
  const end = () => {
    cancelAnimationFrame(frame.current);
    drag.current = null;
    delete root.current!.dataset.held;
    document.documentElement.removeAttribute(SCRUBBING);
    (target?.current ?? window).dispatchEvent(new Event('scroll'));
  };

  return (
    <div
      ref={root}
      className={`scrub ${side}${hidden ? ' hidden' : ''}`}
      style={{ '--scrub-thumb': `${THUMB_PX}px` } as CSSProperties}
      aria-hidden="true"
      onPointerDown={(e) => {
        const box = rail.current!.getBoundingClientRect();
        span.current = box.height - THUMB_PX;
        const rel = e.clientY - box.top;
        const thumbTop = frac() * span.current;
        drag.current = { top: box.top, grab: rel >= thumbTop && rel <= thumbTop + THUMB_PX ? rel - thumbTop : THUMB_PX / 2 };
        root.current!.dataset.held = '';
        document.documentElement.setAttribute(SCRUBBING, '');
        e.currentTarget.setPointerCapture(e.pointerId);
        schedule(e.clientY);
      }}
      onPointerMove={(e) => { if (drag.current) schedule(e.clientY); }}
      onPointerUp={(e) => {
        if (scrollOnRelease && drag.current) {
          pointerY.current = e.clientY;
          scrollToFrac(draggedFrac());
        }
        end();
      }}
      onPointerCancel={end}
    >
      <div ref={rail} className="rail">
        <div ref={ticks}>{chapters?.labels.map((label, i) => <i key={i} className="tick" />)}</div>
        <div ref={thumb} className="thumb" />
      </div>
      <div ref={bubble} className="bubble"><b ref={head} /><small ref={sub} /></div>
    </div>
  );
}

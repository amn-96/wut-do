import { nextToFill } from '@wutdo/core';
import { animationDone } from './transition';

/** Longest stretch of one background fill slice. Kept well under a 16 ms frame so a fling is never blocked. */
const SLICE_MS = 8;
/** Slice length once something (find) is waiting for the whole guide. */
const HURRY_SLICE_MS = 24;
const MIN_SLICE_MS = 2;
const IDLE_TIMEOUT_MS = 100;
/** An element with more descendants than this is filled in pieces rather than appended whole. */
const HEAVY_ELEMENTS = 120;

/** Safari has no requestIdleCallback. */
const onIdle: (run: (idle: Pick<IdleDeadline, 'timeRemaining'>) => void) => void = 'requestIdleCallback' in window
  ? (run) => requestIdleCallback(run, { timeout: IDLE_TIMEOUT_MS })
  : (run) => setTimeout(run, 0, { timeRemaining: () => SLICE_MS });

export interface Filler {
  /** Fill page `i` now, in one go, so a jump into it lands on real content. */
  ensure(i: number): void;
  /** Fill the page that has the in-document link target `name`, if it is still a placeholder. */
  ensureAnchor(name: string): void;
  /** Resolves once every page is filled; fills faster meanwhile. */
  finish(): Promise<void>;
  /** Re-estimates placeholder heights from the pages rendered so far (their text size changed). */
  calibrate(): void;
  stop(): void;
}

/** Index of the last section starting at or above `y` (frame coordinates). */
export const sectionAt = (sections: readonly HTMLElement[], y: number) => sections.reduce((at, s, i) => (s.offsetTop <= y ? i : at), 0);

/**
 * Fills a scroll-mode frame's `gs-pending` placeholders from `bodies` (page HTML by index), nearest to the reading line first, in
 * short slices so scrolling keeps its frame budget. The HTML is parsed in the parent (cheap) and only its nodes are moved into the frame.
 * `readingY` is the reading line in frame coordinates; `filled` runs after each page lands, with how far the reading line must be moved
 * to stay on the same text.
 */
export function createFiller(d: Document, bodies: string[], hooks: { prepare: (html: string) => string; readingY: () => number; filled: (section: HTMLElement, shift: number) => void }): Filler {
  const sections = Array.from(d.querySelectorAll<HTMLElement>('section.gs-page'));
  const done = sections.map((s) => !s.classList.contains('gs-pending'));
  const rest = new Map<number, Array<[Element, ChildNode]>>();
  let hurry = false;
  let stopped = false;
  let finished: Promise<void> | undefined;

  /** Where section `i` ends: where the next one starts. Its own box would miss the title margin that collapses out of a filled section. */
  const end = (i: number) => sections[i + 1]?.offsetTop ?? d.documentElement.scrollHeight;

  const calibrate = () => {
    const live = sections.flatMap((s, i) => (done[i] ? [i] : []));
    const chars = live.reduce((n, i) => n + bodies[i]!.length, 0);
    const px = live.reduce((n, i) => n + end(i) - sections[i]!.offsetTop, 0);
    if (!chars) return;
    sections.forEach((s, i) => { if (!done[i]) s.style.height = `${Math.round(bodies[i]!.length * px / chars)}px`; });
  };

  const complete = (i: number) => {
    const section = sections[i]!;
    const [top, endBefore] = [section.offsetTop, end(i)];
    section.classList.remove('gs-pending');
    section.style.height = '';
    done[i] = true;
    const reached = Math.min(1, Math.max(0, (hooks.readingY() - top) / (endBefore - top)));
    hooks.filled(section, (end(i) - endBefore) * reached);
  };

  const step = (i: number, budgetMs: number) => {
    const section = sections[i]!;
    const end = performance.now() + budgetMs;
    let queue = rest.get(i);
    if (!queue) rest.set(i, queue = Array.from(new DOMParser().parseFromString(hooks.prepare(bodies[i]!), 'text/html').body.childNodes, (node) => [section, node]));
    do {
      const [parent, node] = queue.shift()!;
      if (node instanceof Element && node.getElementsByTagName('*').length > HEAVY_ELEMENTS) {
        // Guide pages are usually one wrapper `<div>`; stream its children into an empty copy so the work still comes in small pieces.
        const shell = d.adoptNode(node.cloneNode(false)) as Element;
        parent.appendChild(shell);
        queue.unshift(...Array.from(node.childNodes, (child): [Element, ChildNode] => [shell, child]));
      } else parent.appendChild(d.adoptNode(node));
      void section.offsetHeight; // layout is the cost of an append, so it has to count against the budget
    } while (queue.length && performance.now() < end);
    if (queue.length) return;
    rest.delete(i);
    complete(i);
  };

  const ensure = (i: number) => { if (!done[i]) step(i, Infinity); };

  const run = async () => {
    await animationDone;
    for (let at = sectionAt(sections, hooks.readingY()), i = nextToFill(done, at); i >= 0 && !stopped; at = sectionAt(sections, hooks.readingY()), i = nextToFill(done, at)) {
      // Idle time only, so a scroll in progress keeps its frames; the timeout keeps the fill moving when the thread is never idle.
      const idle = await new Promise<Pick<IdleDeadline, 'timeRemaining'>>(onIdle);
      // A placeholder at the reading line is blank on screen, so it is filled at once.
      step(i, hurry ? HURRY_SLICE_MS : i === at ? Infinity : Math.min(SLICE_MS, Math.max(MIN_SLICE_MS, idle.timeRemaining() - 2)));
    }
  };
  const all = run();

  return {
    ensure,
    ensureAnchor: (name) => { const i = bodies.findIndex((html) => html.includes(`id="${name}"`) || html.includes(`name="${name}"`)); if (i >= 0) ensure(i); },
    finish: () => { hurry = true; return (finished ??= all); },
    calibrate,
    stop: () => { stopped = true; },
  };
}

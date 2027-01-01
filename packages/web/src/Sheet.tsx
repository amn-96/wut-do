import { type ReactNode, type TouchEvent, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Icon } from './Icon';
import { motionOff, tokenMs } from './transition';
import { onBack } from './back';

const DISMISS_PX = 80;
const EXPAND_PX = 40;
const REVEAL_MS = 380;
const CONCEAL_MS = 300;

/**
 * Bottom sheet over a scrim, dismissed by swiping it down or tapping away; `popup` makes it a centred card instead. `docked`
 * slides it out from behind the reader's bottom bar. Dragging up (or tapping the handle) expands a bottom sheet to nearly the
 * whole screen; dragging down then shrinks it back. Portaled to <body> so the reader bar's transform cannot capture its fixed
 * positioning.
 *
 * Leaving by swipe, scrim or back calls `onClose`; with `shrinkTo` (a selector) that exit closes a circle onto the element, and
 * `growFrom` opens it out of that element. `onX` adds an X to the header for a different exit (slides down, calls `onX`).
 */
export function Sheet({ title, onClose, onX, shrinkTo, growFrom, popup, docked, children }: { title: string; onClose: () => void; onX?: () => void; shrinkTo?: string; growFrom?: boolean; popup?: boolean; docked?: boolean; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const sheet = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const drag = useRef<{ x: number; y: number; dy: number; height: number; canGrow: boolean } | null>(null);
  const start = (e: TouchEvent) => {
    const inBody = body.current!.contains(e.target as Node);
    // A swipe that begins in scrolled content scrolls it back instead.
    if (popup || (inBody && body.current!.scrollTop > 0)) return;
    // Content that scrolls keeps its upward swipes.
    const canGrow = !expanded && !(inBody && body.current!.scrollHeight > body.current!.clientHeight);
    drag.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, dy: 0, height: sheet.current!.offsetHeight, canGrow };
  };
  const move = (e: TouchEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.touches[0]!.clientX - d.x;
    d.dy = e.touches[0]!.clientY - d.y;
    const { style } = sheet.current!;
    if (!style.transition && Math.abs(dx) > Math.abs(d.dy)) { drag.current = null; return; }
    style.transition = 'none';
    style.translate = `0 ${Math.max(0, d.dy)}px`;
    const grown = d.canGrow && d.dy < 0;
    style.height = grown ? `${d.height - d.dy}px` : '';
    style.maxHeight = grown ? '100%' : '';
  };
  /** Settles the sheet at its normal or expanded size, animating from wherever a drag left it. */
  const resize = (next: boolean) => {
    const el = sheet.current!;
    const box = () => {
      const { width, height, bottom } = el.getBoundingClientRect();
      return { width: `${width}px`, height: `${height}px`, maxHeight: 'none', marginBottom: `${el.parentElement!.getBoundingClientRect().bottom - bottom}px` };
    };
    const from = box();
    el.style.translate = el.style.height = el.style.maxHeight = '';
    flushSync(() => setExpanded(next));
    const to = box();
    el.style.transition = '';
    if (!motionOff()) el.animate([from, to], { duration: tokenMs('--dur-long'), easing: getComputedStyle(el).getPropertyValue('--ease-emph-decel').trim() });
  };
  const end = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || !sheet.current!.style.transition) return;
    if (d.canGrow && d.dy < -EXPAND_PX) return resize(true);
    if (d.dy > DISMISS_PX && !expanded) return close(d.dy);
    resize(expanded && d.dy <= DISMISS_PX);
  };
  const closing = useRef(false);
  /** Clip circles over the sheet: one sitting on `shrinkTo`, one from there covering all of it. Undefined when that element is not there. */
  const circles = () => {
    const target = shrinkTo && document.querySelector(shrinkTo)?.getBoundingClientRect();
    if (!target) return undefined;
    const own = sheet.current!.getBoundingClientRect();
    const x = target.left + target.width / 2 - own.left, y = target.top + target.height / 2 - own.top;
    const at = (radius: number) => `circle(${radius}px at ${x}px ${y}px)`;
    return [at(target.width / 2), at(Math.hypot(Math.max(x, own.width - x), Math.max(y, own.height - y)))] as const;
  };
  const close = (dy = 0, then = onClose, morph = true) => {
    if (motionOff()) return then();
    if (closing.current) return;
    closing.current = true;
    const tokens = getComputedStyle(document.documentElement);
    const timing = { duration: tokenMs('--dur-medium'), easing: tokens.getPropertyValue('--ease-standard').trim(), fill: 'forwards' } as const;
    sheet.current!.closest('.scrim')!.animate({ opacity: 0 }, { ...timing, pseudoElement: '::before' });
    const onto = morph ? circles() : undefined;
    const exit = popup ? sheet.current!.animate({ opacity: 0, scale: 0.92 }, timing) : onto ? sheet.current!.animate({ clipPath: [onto[1], onto[0]] }, { ...timing, duration: CONCEAL_MS }) : sheet.current!.animate({ translate: [`0 ${dy}px`, '0 110%'] }, timing);
    exit.finished.then(then);
  };
  useLayoutEffect(() => {
    if (!growFrom || motionOff()) return;
    // The rise would move the sheet while it is measured.
    sheet.current!.style.animation = 'none';
    const from = circles();
    if (from) sheet.current!.animate({ clipPath: [...from] }, { duration: REVEAL_MS, easing: getComputedStyle(document.documentElement).getPropertyValue('--ease-standard').trim() });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const latestClose = useRef(close);
  latestClose.current = close;
  useEffect(() => {
    return onBack(() => latestClose.current());
  }, []);
  return createPortal(
    <div className={`scrim${popup ? ' center' : ''}${docked ? ' docked' : ''}`} onClick={() => close()}>
      <div className="tray">
      <div ref={sheet} className={`sheet${popup ? ' popup' : ''}${expanded ? ' expanded' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        {!popup && <button className="grab" onClick={() => resize(!expanded)} aria-label={expanded ? 'Shrink' : 'Expand'} />}
        <header><h2>{title}</h2>{popup && <button className="icon-btn" onClick={() => close()} aria-label="Close"><Icon name="close" /></button>}{!popup && onX && <button className="icon-btn" onClick={() => close(0, onX, false)} aria-label="Close"><Icon name="close" /></button>}</header>
        <div ref={body} className="sheet-body">{typeof children === 'function' ? children(() => close()) : children}</div>
      </div>
      </div>
    </div>,
    document.body,
  );
}

export interface ContentsEntry { label: string; indent?: boolean; heading?: boolean; disabled?: boolean }

/** Jump list for a guide's sections (or pages). `current` is an index into `entries`. */
export function ContentsList({ entries, current, onPick }: { entries: ContentsEntry[]; current: number; onPick: (i: number) => void }) {
  return (
    <ul className="contents">
      {entries.map((e, i) => (
        <li key={i} className={e.heading ? 'group' : ''}>
          {e.heading ? e.label : <button className={`row${i === current ? ' current' : ''}${e.indent ? ' indent' : ''}`} disabled={e.disabled} onClick={() => onPick(i)}>{e.label}</button>}
        </li>
      ))}
    </ul>
  );
}

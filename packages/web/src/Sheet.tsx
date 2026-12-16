import { App as AppPlugin } from '@capacitor/app';
import { type ReactNode, type TouchEvent, useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { motionOff } from './transition';

const DISMISS_PX = 80;

/** Clips the sheet down to `anchor`'s box, undoing a drag of `dy`, so it can open out of that control and fold back into it. */
function foldedInto(sheet: HTMLElement, anchor: HTMLElement, dy: number): Keyframe {
  const to = anchor.getBoundingClientRect(), box = sheet.getBoundingClientRect();
  const top = box.top - dy;
  return { translate: '0 0', opacity: 0.2, clipPath: `inset(${to.top - top}px ${box.right - to.right}px ${top + box.height - to.bottom}px ${to.left - box.left}px round 24px)` };
}
const unfolded = (dy: number): Keyframe => ({ translate: `0 ${dy}px`, opacity: 1, clipPath: 'inset(0px 0px 0px 0px round 28px 28px 0px 0px)' });

/**
 * Bottom sheet over a scrim, dismissed by swiping it down; `popup` makes it a centred card instead. With `anchor` it expands out
 * of that control and folds back into it. Portaled to <body> so the reader bar's transform cannot capture its fixed positioning.
 */
export function Sheet({ title, onClose, popup, anchor, children }: { title: string; onClose: () => void; popup?: boolean; anchor?: HTMLElement; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const sheet = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; dy: number } | null>(null);
  const start = (e: TouchEvent) => {
    // A swipe that begins in scrolled content scrolls it back instead.
    if (popup || (body.current!.scrollTop > 0 && body.current!.contains(e.target as Node))) return;
    drag.current = { x: e.touches[0]!.clientX, y: e.touches[0]!.clientY, dy: 0 };
  };
  const move = (e: TouchEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.touches[0]!.clientX - d.x;
    d.dy = Math.max(0, e.touches[0]!.clientY - d.y);
    if (!sheet.current!.style.transition && Math.abs(dx) > d.dy) { drag.current = null; return; }
    sheet.current!.style.transition = 'none';
    sheet.current!.style.translate = `0 ${d.dy}px`;
  };
  const end = () => {
    const dy = drag.current?.dy ?? 0;
    drag.current = null;
    if (dy > DISMISS_PX) return close(dy);
    sheet.current!.style.transition = sheet.current!.style.translate = '';
  };
  const closing = useRef(false);
  const close = (dy = 0) => {
    if (!anchor || motionOff()) return onClose();
    if (closing.current) return;
    closing.current = true;
    const timing = { duration: 280, easing: 'cubic-bezier(.3, 0, .2, 1)', fill: 'forwards' } as const;
    sheet.current!.parentElement!.animate({ backgroundColor: 'transparent' }, timing);
    sheet.current!.animate([unfolded(dy), foldedInto(sheet.current!, anchor, dy)], timing).finished.then(onClose);
  };
  useLayoutEffect(() => {
    if (!anchor || motionOff()) return;
    const easing = getComputedStyle(document.documentElement).getPropertyValue('--nav-spring');
    sheet.current!.animate([foldedInto(sheet.current!, anchor, 0), unfolded(0)], { duration: 461, easing });
  }, []);
  const latestClose = useRef(close);
  latestClose.current = close;
  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => latestClose.current());
    return () => { back.then((h) => h.remove()); };
  }, []);
  return createPortal(
    <div className={`scrim${popup ? ' center' : ''}`} onClick={() => close()}>
      <div ref={sheet} className={`sheet${popup ? ' popup' : ''}${anchor ? ' anchored' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        {!popup && <div className="grab" aria-hidden="true" />}
        <header><h2>{title}</h2><button className="icon-btn" onClick={() => close()} aria-label="Close"><span className="material-symbols-rounded" aria-hidden="true">close</span></button></header>
        <div ref={body} className="sheet-body">{typeof children === 'function' ? children(() => close()) : children}</div>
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

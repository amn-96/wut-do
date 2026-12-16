import { App as AppPlugin } from '@capacitor/app';
import { type ReactNode, type TouchEvent, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { motionOff } from './transition';

const DISMISS_PX = 80;

/**
 * Bottom sheet over a scrim, dismissed by swiping it down or tapping away; `popup` makes it a centred card instead. `docked`
 * slides it out from behind the reader's bottom bar. Portaled to <body> so the reader bar's transform cannot capture its fixed
 * positioning.
 */
export function Sheet({ title, onClose, popup, docked, children }: { title: string; onClose: () => void; popup?: boolean; docked?: boolean; children: ReactNode | ((close: () => void) => ReactNode) }) {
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
    if (popup || motionOff()) return onClose();
    if (closing.current) return;
    closing.current = true;
    const tokens = getComputedStyle(document.documentElement);
    const timing = { duration: parseFloat(tokens.getPropertyValue('--dur-medium')), easing: tokens.getPropertyValue('--ease-standard').trim(), fill: 'forwards' } as const;
    sheet.current!.closest('.scrim')!.animate({ opacity: 0 }, { ...timing, pseudoElement: '::before' });
    sheet.current!.animate({ translate: [`0 ${dy}px`, '0 100%'] }, timing).finished.then(onClose);
  };
  const latestClose = useRef(close);
  latestClose.current = close;
  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => latestClose.current());
    return () => { back.then((h) => h.remove()); };
  }, []);
  return createPortal(
    <div className={`scrim${popup ? ' center' : ''}${docked ? ' docked' : ''}`} onClick={() => close()}>
      <div className="tray">
      <div ref={sheet} className={`sheet${popup ? ' popup' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        {!popup && <div className="grab" aria-hidden="true" />}
        <header><h2>{title}</h2>{popup && <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>}</header>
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

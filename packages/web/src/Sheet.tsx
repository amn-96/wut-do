import { App as AppPlugin } from '@capacitor/app';
import { type ReactNode, type TouchEvent, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

const DISMISS_PX = 80;

/**
 * Bottom sheet over a scrim, dismissed by swiping it down; `popup` makes it a centred card instead. Portaled to <body> so the
 * reader bar's transform cannot capture its fixed positioning.
 */
export function Sheet({ title, onClose, popup, children }: { title: string; onClose: () => void; popup?: boolean; children: ReactNode }) {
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
    if (dy > DISMISS_PX) return latestClose.current();
    sheet.current!.style.transition = sheet.current!.style.translate = '';
  };
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => latestClose.current());
    return () => { back.then((h) => h.remove()); };
  }, []);
  return createPortal(
    <div className={`scrim${popup ? ' center' : ''}`} onClick={onClose}>
      <div ref={sheet} className={`sheet${popup ? ' popup' : ''}`} role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        {!popup && <div className="grab" aria-hidden="true" />}
        <header><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><span className="material-symbols-rounded" aria-hidden="true">close</span></button></header>
        <div ref={body} className="sheet-body">{children}</div>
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

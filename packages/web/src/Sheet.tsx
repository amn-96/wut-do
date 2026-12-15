import { App as AppPlugin } from '@capacitor/app';
import { type ReactNode, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';

/** Bottom sheet over a scrim. Portaled to <body> so the reader bar's transform cannot capture its fixed positioning. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => latestClose.current());
    return () => { back.then((h) => h.remove()); };
  }, []);
  return createPortal(
    <div className="scrim" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <header><h2>{title}</h2><button className="icon-btn" onClick={onClose} aria-label="Close"><span className="material-symbols-rounded" aria-hidden="true">close</span></button></header>
        <div className="sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export interface ContentsEntry { label: string; indent?: boolean; heading?: boolean; disabled?: boolean }

/** Jump list for a guide's sections (or pages). `current` is an index into `entries`. */
export function ContentsSheet({ entries, current, onPick, onClose, extra }: { entries: ContentsEntry[]; current: number; onPick: (i: number) => void; onClose: () => void; extra?: ReactNode }) {
  return (
    <Sheet title="Contents" onClose={onClose}>
      {extra}
      <ul className="contents">
        {entries.map((e, i) => (
          <li key={i} className={e.heading ? 'group' : ''}>
            {e.heading ? e.label : <button className={`row${i === current ? ' current' : ''}${e.indent ? ' indent' : ''}`} disabled={e.disabled} onClick={() => { onPick(i); onClose(); }}>{e.label}</button>}
          </li>
        ))}
      </ul>
    </Sheet>
  );
}

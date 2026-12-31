import type { ContentService, DownloadState, StorageUse } from '@wutdo/core';
import { type CSSProperties, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { motionOff } from './transition';

/** Runs an async action, keeping its error for display and the action itself for Retry. */
export function useGuard() {
  const [err, setErr] = useState('');
  const last = useRef<() => Promise<void>>(undefined);
  const guard = async (fn: () => Promise<void>) => { last.current = fn; setErr(''); try { await fn(); } catch (e) { setErr(String((e as Error).message ?? e)); } };
  return { err, guard, retry: () => last.current && guard(last.current) };
}

export const useDownloads = (service: ContentService) => useSyncExternalStore((cb) => service.subscribeDownloads(cb), () => service.downloads());
export const useSyncing = (service: ContentService) => useSyncExternalStore((cb) => service.sync.subscribe(cb), () => service.sync.syncing());
/** Byte count for display. */
export const fmt = (n: number) => (n > 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n > 2 ** 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : `${n && Math.max(1, Math.round(n / 1024))} KB`);
const STORAGE_PARTS: Array<[keyof StorageUse, string]> = [['text', 'Guide text'], ['images', 'Images'], ['covers', 'Cover art'], ['progress', 'Progress'], ['embeddings', 'Game Search Data'], ['models', 'Search models'], ['other', 'Other']];
/** Lists the parts that are set. `onClearSearch` puts a clear button under the size of the search data, when there is any. */
export const StorageParts = ({ use, onClearSearch }: { use: Partial<StorageUse>; onClearSearch?: () => void }) => (
  <dl className="storage-parts">{STORAGE_PARTS.map(([part, label]) => {
    const bytes = use[part];
    if (bytes === undefined) return null;
    const clear = part === 'embeddings' && bytes > 0 && onClearSearch;
    return (
      <div key={part} className={clear ? 'clearable' : undefined}>
        <dt>{label}</dt>
        <dd>{fmt(bytes)}{clear && <button onClick={clear} aria-label="Clear RAG search data" title="Clear RAG search data"><Icon name="wutdo_ai_delete" /></button>}</dd>
      </div>
    );
  })}</dl>
);
export function progressLabel({ done, total, phase, images }: NonNullable<DownloadState['current']>) {
  if (phase === 'hub-found') return 'Found on Hub';
  if (phase === 'hub-download') return `Downloading ${fmt(done)} / ${fmt(total)}`;
  if (phase === 'hub-unpack') return `Unpacking ${Math.round((done / total) * 100)}%`;
  if (!total) return 'starting…';
  return phase === 'images' ? `images ${done}/${total}` : `page ${done}/${total}${images ? ` · images ${images.done}/${images.total}` : ''}`;
}
export const ProgressMeter = ({ done, total }: { done: number; total: number }) => (
  <div className="meter" role="progressbar" aria-valuenow={done} aria-valuemax={total}><div style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>
);

export const Notice = ({ err, onRetry }: { err: string; onRetry?: () => void }) => err ? (
  <div className="notice" role="alert"><Icon name="error" /><span>{err}</span>{onRetry && <button className="tonal" onClick={onRetry}>Retry</button>}</div>
) : null;

/** M3 snackbar: shows `message` for 4 s. */
export function Toast({ message, onDone }: { message: string; onDone: () => void }) {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDone, 4000);
    return () => clearTimeout(timer);
  }, [message]);
  return message ? <div className="toast" role="alert">{message}</div> : null;
}

export const Empty = ({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) => (
  <div className="empty"><Icon name={icon} /><h2>{title}</h2><p>{children}</p></div>
);

export interface Option<T> { id: T; label: string; icon?: string; swatch?: string }

/** The one single-choice control: a list of radio rows, optionally laid out in `cols` columns (two at most on a settings page in portrait). */
export function Choice<T extends string>({ value, options, onChange, label, cols = 1 }: { value: T; options: Array<Option<T>>; onChange: (v: T) => void; label: string; cols?: number }) {
  return (
    <div className="choice" role="radiogroup" aria-label={label} style={{ '--cols': cols } as CSSProperties}>
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={o.id === value} className={o.id === value ? 'on' : ''} onClick={() => onChange(o.id)}>
          {o.swatch && <i className="swatch" style={{ background: o.swatch }} />}{o.icon && <Icon name={o.icon} />}{o.label}
        </button>
      ))}
    </div>
  );
}

const OptionBody = ({ o }: { o: Option<string> }) => <>{o.swatch && <i className="swatch" style={{ background: o.swatch }} />}{o.icon && <Icon name={o.icon} />}<span className="opt-label">{o.label}</span></>;

/**
 * M3 exposed dropdown: a field showing the choice, opening a menu of options below it (above when the screen ends first).
 * The menu is portaled to <body>, since the reader panel's `contain: paint` would clip it.
 */
export function Select<T extends string>({ value, options, onChange, label }: { value: T; options: Array<Option<T>>; onChange: (v: T) => void; label: string }) {
  const field = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const current = options.find((o) => o.id === value);
  const below = at ? innerHeight - at.bottom >= 200 || innerHeight - at.bottom > at.top : true;
  const menuStyle = at && { left: at.left, width: at.width, ...(below ? { top: at.bottom + 4, maxHeight: innerHeight - at.bottom - 12 } : { bottom: innerHeight - at.top + 4, maxHeight: at.top - 12 }) };
  return (
    <>
      <button ref={field} type="button" className="select" aria-haspopup="listbox" aria-expanded={!!at} aria-label={label} onClick={() => setAt(field.current!.getBoundingClientRect())}>
        {current && <OptionBody o={current} />}<Icon name="arrow_drop_down" />
      </button>
      {at && createPortal(
        <div className="menu-scrim" onClick={() => setAt(null)}>
          <ul ref={unroll} className="menu" role="listbox" aria-label={label} style={menuStyle!} onClick={(e) => e.stopPropagation()}>
            {options.map((o) => (
              <li key={o.id}><button role="option" aria-selected={o.id === value} className={o.id === value ? 'on' : ''} onClick={() => { onChange(o.id); setAt(null); }}><OptionBody o={o} /></button></li>
            ))}
          </ul>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Rolls a drop-down open from the edge it hangs on, keeping its rounded end and shadow; CSS cannot animate to its height. */
function unroll(menu: HTMLUListElement | null) {
  if (!menu || motionOff()) return;
  menu.animate([{ height: '16px', paddingBottom: 0, overflow: 'hidden' }, { height: `${menu.offsetHeight}px`, overflow: 'hidden' }], { duration: 300, easing: 'cubic-bezier(.2, 0, 0, 1)' });
  menu.animate([{ opacity: 0 }, { opacity: 1 }], 60);
  [...menu.children].forEach((li, i) => li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150, delay: 60 + Math.min(i, 6) * 45, fill: 'backwards' }));
}

/** `image` stands in for the icon font where the glyph is someone's logo. */
export interface MenuAction { icon?: string; image?: string; label: string; onPick: () => void; disabled?: boolean }

/** An icon button that opens a menu of actions under it. */
export function MenuButton({ icon, label, actions, alert }: { icon: string; label: string; actions: MenuAction[]; /** Marks the button with a red "!", read out as this. */ alert?: string }) {
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  return (
    <>
      <button ref={button} className={`icon-btn${at ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={!!at} aria-label={label} onClick={() => setAt(button.current!.getBoundingClientRect())}><Icon name={icon} />{alert && <span className="badge alert" role="img" aria-label={alert}>!</span>}</button>
      {at && createPortal(
        <div className="menu-scrim" onClick={() => setAt(null)}>
          <ul ref={unroll} className="menu" role="menu" aria-label={label} style={{ top: at.bottom + 4, right: innerWidth - at.right, minWidth: 180 }} onClick={(e) => e.stopPropagation()}>
            {actions.map((action) => <li key={action.label} role="none"><button role="menuitem" disabled={action.disabled} onClick={() => { setAt(null); action.onPick(); }}>{action.image ? <img className="logo-icon" src={action.image} alt="" /> : <Icon name={action.icon!} />}{action.label}</button></li>)}
          </ul>
        </div>,
        document.body,
      )}
    </>
  );
}

export const Switch = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
);

export const TopBar = ({ title, onBack, children }: { title: string; onBack: () => void; children?: ReactNode }) => (
  <header className="top-bar"><button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="arrow_back" /></button><h1>{title}</h1>{children}</header>
);

export const Card = ({ title, children }: { title: string; children: ReactNode }) => <section className="card"><h2>{title}</h2>{children}</section>;
export const Field = ({ label, children }: { label: string; children: ReactNode }) => <div className="setting-field"><div className="label">{label}</div>{children}</div>;
export const Toggle = ({ label, ...control }: { label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="toggle-row"><span className="toggle-label">{label}</span><Switch {...control} label={label} /></label>
);
/** Reader backgrounds are fixed neutrals, independent of the app palette (theme.css `--reader-*`). */
export const READER_BGS = [{ id: 'paper', label: 'Paper', swatch: '#f2f2ee' }, { id: 'grey', label: 'Grey', swatch: '#2d2f33' }, { id: 'oled', label: 'OLED', swatch: '#000' }] as const;

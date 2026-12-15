import { type ReactNode, useRef, useState } from 'react';
import { Icon } from './Icon';

/** Runs an async action, keeping its error for display and the action itself for Retry. */
export function useGuard() {
  const [err, setErr] = useState('');
  const last = useRef<() => Promise<void>>(undefined);
  const guard = async (fn: () => Promise<void>) => { last.current = fn; setErr(''); try { await fn(); } catch (e) { setErr(String((e as Error).message ?? e)); } };
  return { err, guard, retry: () => last.current && guard(last.current) };
}

export const Notice = ({ err, onRetry }: { err: string; onRetry?: () => void }) => err ? (
  <div className="notice" role="alert"><Icon name="error" /><span>{err}</span>{onRetry && <button className="tonal" onClick={onRetry}>Retry</button>}</div>
) : null;

export const Empty = ({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) => (
  <div className="empty"><Icon name={icon} /><h2>{title}</h2><p>{children}</p></div>
);

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ id: T; label: string }>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => <button key={o.id} type="button" className={o.id === value ? 'on' : ''} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>{o.id === value && <Icon name="check" />}{o.label}</button>)}
    </div>
  );
}

export const Switch = ({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) => (
  <input type="checkbox" role="switch" className="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
);

export const TopBar = ({ title, onBack }: { title: string; onBack: () => void }) => (
  <header className="top-bar"><button className="icon-btn" onClick={onBack} aria-label="Back"><Icon name="arrow_back" /></button><h1>{title}</h1></header>
);

import { useEffect, useState } from 'react';
import { Icon } from './Icon';

/** Search box with match count and prev/next. Enter = next, Shift+Enter = previous. Debounced so big guides stay responsive. */
export function FindBar({ total, index, onQuery, onStep }: { total: number; index: number; onQuery: (q: string) => void; onStep: (delta: 1 | -1) => void }) {
  const [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => onQuery(q), 200); return () => clearTimeout(t); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <span className="find">
      <input
        type="search"
        autoFocus
        value={q}
        placeholder="Find in guide"
        aria-label="Find in guide"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onStep(e.shiftKey ? -1 : 1); } }}
      />
      {q.trim() && <small>{total ? `${index + 1}/${total}` : '0'}</small>}
      <button className="icon-btn" disabled={!total} onClick={() => onStep(-1)} aria-label="Previous match"><Icon name="keyboard_arrow_up" /></button>
      <button className="icon-btn" disabled={!total} onClick={() => onStep(1)} aria-label="Next match"><Icon name="keyboard_arrow_down" /></button>
    </span>
  );
}

export const wrap = (i: number, n: number) => (n ? (i + n) % n : 0);

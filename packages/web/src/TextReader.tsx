import { type Match, type ViewDoc, findMatches } from '@guide-shelf/core';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { wrap } from './FindBar';
import { Icon } from './Icon';
import { type Chrome, ReaderBar } from './ReaderBar';
import { ContentsSheet } from './Sheet';
import { stickyOffset } from './HtmlFrame';
import type { Jump, Position } from './position';
import { DEFAULT_FONT } from './settings';

type TextDoc = Extract<ViewDoc, { kind: 'text' }>;
const COLS = 80; // classic guides are hard-wrapped at 79-80 columns

/** Per-guide "rewrap" preference. Off by default: the text as authored is the reliable view. */
function useReflow(guideKey: string) {
  const KEY = 'guide-shelf.reflow';
  const read = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };
  const [on, setOn] = useState(() => read()[guideKey] ?? false);
  const set = (v: boolean) => { setOn(v); try { localStorage.setItem(KEY, JSON.stringify({ ...read(), [guideKey]: v })); } catch { /* private mode */ } };
  return [on, set] as const;
}

/**
 * Plain-text guide. Default: exactly as authored, monospace, scaled so 80 columns fit the width at the default text size (larger
 * sizes scroll sideways). Optional per-guide rewrap joins hard-wrapped prose. Contents come only from the author's own list;
 * search is literal. The reading position is a source line, so it survives rewrap and size changes.
 */
export function TextReader({ doc, fontSize, guideKey, initial, onPosition, chrome, jump }: { doc: TextDoc; fontSize: number; guideKey: string; initial?: Position; onPosition: (p: Position) => void; chrome: Chrome; jump?: Jump }) {
  const [reflow, setReflow] = useReflow(guideKey);
  const [query, setQuery] = useState('');
  const [cur, setCur] = useState(0);
  const [section, setSection] = useState(-1);
  const [contentsOpen, setContentsOpen] = useState(false);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const outer = useRef<HTMLDivElement>(null);
  const topLine = useRef<number | null>(initial?.line ?? null); // null until restored, so early scroll events don't overwrite it

  const items = useMemo(() => (reflow ? doc.blocks.map((b) => b.text) : doc.lines), [doc, reflow]);
  const itemOfLine = (line: number) => {
    if (!reflow) return line;
    let lo = 0, hi = doc.blocks.length - 1; // last block starting at or before `line`
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (doc.blocks[mid]!.line <= line) lo = mid; else hi = mid - 1; }
    return lo;
  };
  const matches = useMemo(() => findMatches(items, query), [items, query]);
  const byItem = useMemo(() => {
    const m = new Map<number, Array<Match & { n: number }>>();
    matches.forEach((x, n) => m.set(x.item, [...(m.get(x.item) ?? []), { ...x, n }]));
    return m;
  }, [matches]);

  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bar = stickyOffset;
  const scrollToItem = (i: number) => {
    const el = box.current?.querySelector(`[data-i="${i}"]`);
    if (el) window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - bar() });
  };
  const step = (d: 1 | -1) => { const n = wrap(cur + d, matches.length); setCur(n); if (matches[n]) scrollToItem(matches[n]!.item); };
  const onQuery = (q: string) => { setQuery(q); setCur(0); };
  useEffect(() => { if (matches[0]) scrollToItem(matches[0].item); }, [matches]); // eslint-disable-line react-hooks/exhaustive-deps

  // Which of the author's sections is at the top of the screen.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const i = topItem();
        if (i !== null && topLine.current !== null) { topLine.current = reflow ? doc.blocks[i]!.line : i; onPosition({ line: topLine.current }); }
        let at = -1;
        doc.toc.forEach((e, k) => {
          if (e.line === null) return;
          const el = box.current?.querySelector(`[data-i="${itemOfLine(e.line)}"]`);
          if (el && el.getBoundingClientRect().top <= bar() + 2) at = k;
        });
        setSection(at);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, [doc, reflow]); // eslint-disable-line react-hooks/exhaustive-deps

  /** First rendered item at or below the top of the reading area (binary search; lines are in order). */
  const topItem = (): number | null => {
    const kids = box.current?.children;
    if (!kids?.length) return null;
    const y = bar();
    let lo = 0, hi = kids.length - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (kids[mid]!.getBoundingClientRect().bottom <= y) lo = mid + 1; else hi = mid; }
    return lo;
  };

  // At the default size, 80 columns fill the width; A+/A- scale from there.
  const fitPx = width ? Math.max(7, (Math.min(DEFAULT_FONT, width / (0.6 * COLS)) * fontSize) / DEFAULT_FONT) : fontSize;
  // Kept blocks in rewrap shrink so their widest line fits (minus the pre's 8px padding each side) instead of scrolling sideways.
  const blockCols = useMemo(() => doc.blocks.map((b) => Math.max(...b.text.split('\n').map((l) => l.length))), [doc]);
  const prePx = (i: number) => (width ? Math.max(7, Math.min(0.8 * fontSize, (width - 16) / (0.6 * blockCols[i]!))) : undefined);

  useEffect(() => {
    if (jump?.pos.line == null) return;
    topLine.current = jump.pos.line;
    scrollToItem(itemOfLine(jump.pos.line));
  }, [jump]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the same line at the top when the layout changes (open, rewrap, text size, rotation).
  useLayoutEffect(() => {
    if (!width) return;
    const line = topLine.current ?? 0;
    topLine.current = line;
    if (line > 0) scrollToItem(itemOfLine(line));
  }, [width, reflow, fontSize]); // eslint-disable-line react-hooks/exhaustive-deps
  const hl = (i: number, text: string): ReactNode => {
    const ms = byItem.get(i);
    if (!ms) return text || ' ';
    const out: ReactNode[] = [];
    let pos = 0;
    for (const m of ms) {
      out.push(text.slice(pos, m.start), <mark key={m.n} className={m.n === cur ? 'gs-cur' : ''}>{text.slice(m.start, m.end)}</mark>);
      pos = m.end;
    }
    out.push(text.slice(pos));
    return out;
  };

  return (
    <div ref={outer}>
      <ReaderBar
        chrome={chrome}
        find={{ total: matches.length, index: cur, onQuery, onStep: step }}
        actions={<>
          {doc.toc.length > 0 && <button className="icon-btn" onClick={() => setContentsOpen(true)} aria-label="Contents"><Icon name="list" /></button>}
          <button className={`icon-btn${reflow ? ' on' : ''}`} aria-pressed={reflow} aria-label="Rewrap" title="Join hard-wrapped lines into paragraphs. Can misjudge tables; off shows the guide exactly as written." onClick={() => { setReflow(!reflow); setCur(0); }}><Icon name="wrap_text" /></button>
        </>}
      />
      {contentsOpen && (
        <ContentsSheet
          entries={doc.toc.map((e) => ({ label: e.title, indent: e.level === 2, disabled: e.line === null }))}
          current={section}
          onPick={(k) => { const line = doc.toc[k]!.line; if (line !== null) scrollToItem(itemOfLine(line)); }}
          onClose={() => setContentsOpen(false)}
        />
      )}
      {reflow ? (
        <article ref={box} style={{ fontSize }}>
          {doc.blocks.map((b, i) => b.type === 'prose' ? <p key={i} data-i={i}>{hl(i, b.text)}</p> : <pre key={i} data-i={i} style={{ fontSize: prePx(i) }}>{hl(i, b.text)}</pre>)}
        </article>
      ) : (
        <div ref={box} className="txt-raw" style={{ fontSize: fitPx }}>
          {doc.lines.map((l, i) => <div key={i} data-i={i}>{hl(i, l)}</div>)}
        </div>
      )}
    </div>
  );
}

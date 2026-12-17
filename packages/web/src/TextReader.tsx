import { type Match, type SectionScope, type ViewDoc, findMatches, lastAtOrBefore } from '@wutdo/core';
import { type ReactNode, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { wrap } from './FindBar';
import { type Chrome, ReaderBar } from './ReaderBar';
import { scrubbing } from './ScrubBar';
import { stickyOffset } from './HtmlFrame';
import type { Jump, Position } from './position';
import { DEFAULT_FONT } from './settings';

const hangingIndent = (line: string) => {
  const indent = line.length - line.trimStart().length;
  return indent ? { paddingLeft: `${indent}ch`, textIndent: `-${indent}ch` } : undefined;
};

type TextDoc = Extract<ViewDoc, { kind: 'text' }>;
const COLS = 80; // classic guides are hard-wrapped at 79-80 columns
const MIN_PX = 8; // Android WebView never draws text smaller than this, whatever we ask for
const CHUNK_LINES = 200; // items per chunk; offscreen chunks skip layout and paint (content-visibility), so a 10k-line guide costs about one screen
const CHUNK_BLOCKS = 20;
const MONO_LH = 1.35; // theme.css --reader-lh-mono and -prose: only seed the height guess for chunks not yet rendered
const PROSE_LH = 1.55;
type Hit = Match & { n: number };

function highlight(text: string, hits: Hit[] | undefined, cur: number): ReactNode {
  if (!hits) return text || ' ';
  const out: ReactNode[] = [];
  let pos = 0;
  for (const m of hits) {
    out.push(text.slice(pos, m.start), <mark key={m.n} className={m.n === cur ? 'gs-cur' : ''}>{text.slice(m.start, m.end)}</mark>);
    pos = m.end;
  }
  out.push(text.slice(pos));
  return out;
}

/** A chunk's lines as one string, one newline each. Marks split it into text nodes only where a hit sits. */
function flatText(lines: string[], from: number, hits: Map<number, Hit[]> | undefined, cur: number): ReactNode {
  if (!hits) return `${lines.join('\n')}\n`;
  const out: ReactNode[] = [];
  let text = '';
  lines.forEach((line, k) => {
    let pos = 0;
    for (const m of hits.get(from + k) ?? []) {
      out.push(text + line.slice(pos, m.start), <mark key={m.n} className={m.n === cur ? 'gs-cur' : ''}>{line.slice(m.start, m.end)}</mark>);
      text = '';
      pos = m.end;
    }
    text += `${line.slice(pos)}\n`;
  });
  out.push(text);
  return out;
}

interface ChunkProps { doc: TextDoc; c: number; reflow: boolean; overFit: boolean; fontSize: number; prePx: (i: number) => number | undefined; height: number; hits: Map<number, Hit[]> | undefined; cur: number }

const NEAR = '3000px 0px'; // wrapped as-authored chunks grow their per-line rows this far ahead of the viewport

/**
 * One slice of the guide. Memoized: only chunks holding search hits re-render when the query or current match changes.
 * Wrapped as-authored text needs a row per line for the hanging indent, but 15k rows cost about a second to mount, so a chunk
 * stays plain pre-wrapped text until it nears the viewport, then keeps its rows. `data-rows` tells the position math which it is.
 */
const Chunk = memo(({ doc, c, reflow, overFit, prePx, height, hits, cur }: ChunkProps) => {
  const [near, setNear] = useState(false);
  const section = useRef<HTMLElement>(null);
  const lazy = overFit && !reflow;
  useEffect(() => {
    if (!lazy || near || !section.current) return;
    const seen = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) setNear(true); }, { rootMargin: NEAR });
    seen.observe(section.current);
    return () => seen.disconnect();
  }, [lazy, near]);
  const size = reflow ? CHUNK_BLOCKS : CHUNK_LINES;
  const from = c * size;
  const to = Math.min(from + size, reflow ? doc.blocks.length : doc.lines.length);
  const style = { containIntrinsicSize: `auto ${height}px` };
  if (!reflow && !(overFit && near)) return <section ref={section} className="chunk" data-c={c} style={style}>{flatText(doc.lines.slice(from, to), from, hits, cur)}</section>;
  const rows: ReactNode[] = [];
  for (let i = from; i < to; i++) {
    if (reflow) {
      const b = doc.blocks[i]!;
      rows.push(b.type === 'prose' ? <p key={i} data-i={i}>{highlight(b.text, hits?.get(i), cur)}</p> : <pre key={i} data-i={i} style={{ fontSize: prePx(i) }}>{highlight(b.text, hits?.get(i), cur)}</pre>);
    } else {
      const line = doc.lines[i]!;
      rows.push(<div key={i} data-i={i} style={overFit ? hangingIndent(line) : undefined}>{highlight(line, hits?.get(i), cur)}</div>);
    }
  }
  return <section ref={section} className="chunk" data-c={c} data-rows style={style}>{rows}</section>;
});

interface ChunksProps extends Omit<ChunkProps, 'c' | 'height' | 'hits'> { active: boolean; heights: number[]; hitsByChunk: Map<number, Map<number, Hit[]>>; curChunk: number }

/** All chunks of one tree. An inactive tree is left exactly as it was, so toggling back to it re-renders nothing it had already built. */
const Chunks = memo(({ heights, hitsByChunk, curChunk, cur, ...rest }: ChunksProps) => (
  <>{heights.map((height, c) => <Chunk key={c} {...rest} c={c} height={height} hits={hitsByChunk.get(c)} cur={c === curChunk ? cur : -1} />)}</>
), (before, after) => !after.active || (Object.keys(before) as (keyof ChunksProps)[]).every((k) => before[k] === after[k]));

/**
 * Plain-text guide. Default: exactly as authored, monospace, scaled so 80 columns fit the width at the default text size (larger
 * sizes wrap lines with a hanging indent). Optional per-guide rewrap joins hard-wrapped prose. Contents come only from the author's own list;
 * search is literal. The reading position is a source line, so it survives rewrap and size changes.
 */
export function TextReader({ doc, fontSize, initial, reflow: initialReflow, onReflow, onPosition, chrome, jump }: { doc: TextDoc; fontSize: number; initial?: Position; reflow: boolean; onReflow: (on: boolean) => void; onPosition: (p: Position) => void; chrome: Chrome; jump?: Jump }) {
  const [reflow, setReflow] = useState(initialReflow);
  const [query, setQuery] = useState('');
  const [cur, setCur] = useState(0);
  const [section, setSection] = useState(-1);
  const [width, setWidth] = useState(0);
  const rawBox = useRef<HTMLDivElement>(null);
  const articleBox = useRef<HTMLElement>(null);
  const box = reflow ? articleBox : rawBox;
  // Rewrap and as-authored are both kept in the DOM once shown (the hidden one costs no layout or paint), so toggling back is a swap.
  // Building the other tree ahead in idle time was tried: it does not shorten the first toggle, whose cost is the first style recalc and commit.
  const built = useRef(new Set<boolean>());
  built.current.add(reflow);
  const outer = useRef<HTMLDivElement>(null);
  const topLine = useRef<number | null>(initial?.line ?? null); // null until restored, so early scroll events don't overwrite it

  const items = useMemo(() => (reflow ? doc.blocks.map((b) => b.text) : doc.lines), [doc, reflow]);
  const blockLines = useMemo(() => doc.blocks.map((b) => b.line), [doc]);
  const itemOfLine = (line: number) => (reflow ? Math.max(0, lastAtOrBefore(blockLines, line)) : line);
  const size = reflow ? CHUNK_BLOCKS : CHUNK_LINES;
  const matches = useMemo(() => findMatches(items, query), [items, query]);
  const hitsByChunk = useMemo(() => {
    const chunks = new Map<number, Map<number, Hit[]>>();
    matches.forEach((x, n) => {
      const inChunk = chunks.get(Math.floor(x.item / size)) ?? new Map<number, Hit[]>();
      inChunk.set(x.item, [...(inChunk.get(x.item) ?? []), { ...x, n }]);
      chunks.set(Math.floor(x.item / size), inChunk);
    });
    return chunks;
  }, [matches, size]);
  const curChunk = matches[cur] ? Math.floor(matches[cur]!.item / size) : -1;

  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const bar = stickyOffset;
  // A chunk without rows is one text node, so a line sits at chunk top + its share of the chunk height.
  const itemTop = (i: number): number | null => {
    const chunk = box.current?.children[Math.floor(i / size)];
    if (!chunk) return null;
    if (chunk.hasAttribute('data-rows')) return chunk.querySelector(`[data-i="${i}"]`)?.getBoundingClientRect().top ?? null;
    const rect = chunk.getBoundingClientRect();
    return rect.top + ((i % size) * rect.height) / linesIn(Math.floor(i / size));
  };
  const linesIn = (c: number) => Math.min(size, items.length - c * size);
  // Chunks below the viewport are laid out at a guessed height until first shown, so one jump can land short: re-aim until it settles.
  const scrollToItem = (i: number) => {
    let tries = 0;
    const aim = () => {
      const top = itemTop(i);
      if (top === null) return;
      const off = top - bar();
      if (Math.abs(off) < 1) return;
      window.scrollBy({ top: off });
      if (++tries < 4) requestAnimationFrame(aim);
    };
    aim();
  };
  const step = (d: 1 | -1) => { const n = wrap(cur + d, matches.length); setCur(n); if (matches[n]) scrollToItem(matches[n]!.item); };
  const scopeRef = useRef<SectionScope | undefined>(undefined);
  const onQuery = (q: string, scope?: SectionScope) => { scopeRef.current = scope; setQuery(q); setCur(0); };
  useEffect(() => {
    if (!matches[0]) return;
    const scope = scopeRef.current;
    scopeRef.current = undefined;
    let first = 0;
    if (scope?.lines) {
      const [from, to] = [itemOfLine(scope.lines[0]), itemOfLine(scope.lines[1] - 1)];
      first = Math.max(0, matches.findLastIndex((m) => m.item >= from && m.item <= to));
    }
    setCur(first);
    scrollToItem(matches[first]!.item);
  }, [matches]); // eslint-disable-line react-hooks/exhaustive-deps

  // Entries the author gave a line for, as ascending item indexes, with their place in the full contents list.
  const tocAt = useMemo(() => doc.toc.flatMap((e, k) => (e.line === null ? [] : [{ k, item: itemOfLine(e.line) }])), [doc, reflow]); // eslint-disable-line react-hooks/exhaustive-deps
  const tocItems = useMemo(() => tocAt.map((t) => t.item), [tocAt]);

  const chapters = useMemo(() => ({
    labels: tocAt.map((t) => doc.toc[t.k]!.title),
    offsets: () => { const top = window.scrollY - bar(); return tocAt.map((t) => top + (itemTop(t.item) ?? 0)); },
  }), [doc, tocAt, reflow, width, fontSize]); // eslint-disable-line react-hooks/exhaustive-deps

  // Which source line and which of the author's sections is at the top of the screen. Layout reads are a handful of rects, never one per line or entry.
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (scrubbing()) return;
        const i = topItem();
        if (i === null) return;
        if (topLine.current !== null) { topLine.current = reflow ? doc.blocks[i]!.line : i; onPosition({ line: topLine.current }); }
        setSection(tocAt[lastAtOrBefore(tocItems, i)]?.k ?? -1);
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => { window.removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, [doc, reflow, tocAt, tocItems]); // eslint-disable-line react-hooks/exhaustive-deps

  /** First item at or below the top of the reading area: bisect the chunks, then the items of that one chunk. */
  const topItem = (): number | null => {
    const y = bar();
    const firstBelow = (kids: HTMLCollection | undefined) => {
      if (!kids?.length) return null;
      let lo = 0, hi = kids.length - 1;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (kids[mid]!.getBoundingClientRect().bottom <= y) lo = mid + 1; else hi = mid; }
      return lo;
    };
    const c = firstBelow(box.current?.children);
    if (c === null) return null;
    const chunk = box.current!.children[c]!;
    if (chunk.hasAttribute('data-rows')) { const j = firstBelow(chunk.children); return j === null ? null : c * size + j; }
    const rect = chunk.getBoundingClientRect();
    return c * size + Math.min(linesIn(c) - 1, Math.max(0, Math.floor(((y - rect.top) * linesIn(c)) / rect.height)));
  };

  // At the default size, 80 columns fill the width; A+/A- scale from there.
  const fitPx = width ? Math.max(MIN_PX, (Math.min(DEFAULT_FONT, width / (0.6 * COLS)) * fontSize) / DEFAULT_FONT) : fontSize;
  // Past the fit size (or when the width is too narrow for 80 columns at the smallest size) lines are longer than the screen:
  // wrap them under their own indentation instead of scrolling sideways.
  const overFit = fontSize > DEFAULT_FONT || (!!width && width / (0.6 * COLS) < MIN_PX);
  // Kept blocks in rewrap shrink so their widest line fits (minus the pre's 8px padding each side) instead of scrolling sideways.
  const blockCols = useMemo(() => doc.blocks.map((b) => Math.max(...b.text.split('\n').map((l) => l.length))), [doc]);
  const prePx = useMemo(() => (i: number) => (width ? Math.max(7, Math.min(0.8 * fontSize, (width - 16) / (0.6 * blockCols[i]!))) : undefined), [width, fontSize, blockCols]);

  const chunkHeights = useMemo(() => {
    const rowsOf = (text: string, cols: number) => Math.max(1, Math.ceil(text.length / cols));
    const proseCols = Math.min((width || 640) - 24, 80 * 0.6 * fontSize) / (0.5 * fontSize);
    const height = (i: number) => {
      if (!reflow) return fitPx * MONO_LH * (overFit ? rowsOf(doc.lines[i]!, (width || 640) / (0.6 * fitPx)) : 1);
      const b = doc.blocks[i]!;
      if (b.type === 'pre') return b.text.split('\n').length * (prePx(i) ?? fontSize) * MONO_LH + 16 + fontSize;
      return rowsOf(b.text, proseCols) * fontSize * PROSE_LH + fontSize;
    };
    return Array.from({ length: Math.ceil(items.length / size) }, (_, c) => {
      let total = 0;
      for (let i = c * size; i < Math.min((c + 1) * size, items.length); i++) total += height(i);
      return Math.round(total);
    });
  }, [doc, items, reflow, size, width, fontSize, fitPx, overFit, prePx]);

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
  const chunks = (mode: boolean) => <Chunks doc={doc} reflow={mode} active={reflow === mode} overFit={overFit} fontSize={fontSize} prePx={prePx} heights={chunkHeights} hitsByChunk={hitsByChunk} curChunk={curChunk} cur={cur} />;
  return (
    <div ref={outer}>
      <ReaderBar
        chrome={chrome}
        find={{ total: matches.length, index: cur, onQuery, onStep: step }}
        chapters={chapters}
        extras={{
          rewrap: { on: reflow, toggle: () => { setReflow(!reflow); onReflow(!reflow); setCur(0); } },
          contents: { entries: doc.toc.map((e) => ({ label: e.title, indent: e.level === 2, disabled: e.line === null })), current: section, onPick: (k) => { const line = doc.toc[k]!.line; if (line !== null) scrollToItem(itemOfLine(line)); } },
        }}
      />
      {built.current.has(true) && <article ref={articleBox} className={reflow ? undefined : 'off'} style={{ fontSize }}>{chunks(true)}</article>}
      {built.current.has(false) && <div ref={rawBox} className={`txt-raw${overFit ? ' wrap' : ''}${reflow ? ' off' : ''}`} style={{ fontSize: fitPx }}>{chunks(false)}</div>}
    </div>
  );
}

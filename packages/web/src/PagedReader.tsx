import { type GuidePage, type SectionScope, findPage, joinPages, pageAnchor, pageBody } from '@wutdo/core';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { wrap } from './FindBar';
import { type Chrome, ReaderBar } from './ReaderBar';
import { scrubbing } from './ScrubBar';
import { type Filler, sectionAt } from './fill';
import { HtmlFrame, findAnchor, fracInFrame, scrollToFrac, scrollToInFrame, stickyOffset } from './HtmlFrame';
import { countMatches, firstMatchUnder, focusMark, markAll } from './find';
import type { Jump, Position } from './position';

export type PageMode = 'contents' | 'scroll';

/**
 * Multi-page guide. "contents": table of contents, then one page at a time with prev/next. "scroll": every page joined into one
 * continuous document with a jump-to menu that follows the reading position. Links between pages stay inside the guide.
 */
export function PagedReader({ pages, local, css, itemMention, fontSize, mode, setMode, initial, onPosition, chrome, jump }: {
  pages: GuidePage[];
  /** Local URL for a saved image; applied only to the page on screen (see `useLocalUrls`). */
  local: (url: string) => string | undefined;
  css?: string;
  itemMention?: string;
  fontSize: number;
  mode: PageMode;
  setMode: (m: PageMode) => void;
  /** Saved position: page index and fraction through it. Restored once, in either mode. */
  initial?: Position;
  onPosition: (p: Position) => void;
  chrome: Chrome;
  jump?: Jump;
}) {
  const start = initial?.page !== undefined && initial.page >= 0 && initial.page < pages.length ? { page: initial.page, frac: initial.frac } : null;
  const [page, setPage] = useState<number | null>(mode === 'contents' && start ? start.page : null); // contents mode: null = TOC
  const [current, setCurrent] = useState(0); // scroll mode: page in view
  const frame = useRef<HTMLIFrameElement>(null);
  const pending = useRef<{ page: number; hash?: string; hit?: number; frac?: number } | null>(start);
  const restored = useRef(!start); // don't save positions until the saved one has been applied
  const fill = useRef<Filler>(null);
  // Only the page being opened and the one after it are in the first document; the rest fill in once it is on screen.
  const joined = useMemo(() => { const at = pending.current?.page ?? 0; return mode === 'scroll' ? joinPages(pages, new Set([at, at + 1])) : ''; }, [mode, pages]);
  const bodies = useMemo(() => pages.map(pageBody), [pages]);
  const pageHtml = useMemo(() => (mode === 'contents' && page !== null ? pages[page]!.html : ''), [mode, page, pages]);

  // Find. Scroll mode: marks in the joined document. Pages mode: match counts per page, so a step can cross pages.
  const [query, setQuery] = useState('');
  const [hit, setHit] = useState(0);
  const marks = useRef<HTMLElement[]>([]);
  const [scrollTotal, setScrollTotal] = useState(0);
  const counts = useMemo(() => (mode === 'contents' ? pages.map((p) => countMatches(p.html, query)) : []), [mode, pages, query]);
  const total = mode === 'scroll' ? scrollTotal : counts.reduce((a, b) => a + b, 0);
  const remark = () => { const d = frame.current?.contentDocument; marks.current = d ? markAll(d, query) : []; return marks.current.length; };
  const showHit = (g: number) => {
    setHit(g);
    if (mode === 'scroll') return scrollToInFrame(frame.current, focusMark(marks.current, g));
    let p = 0, k = g; // global hit -> (page, nth on page)
    while (p < counts.length - 1 && k >= counts[p]!) k -= counts[p++]!;
    if (p === page) scrollToInFrame(frame.current, focusMark(marks.current, k));
    else { pending.current = { page: p, hit: k }; setPage(p); }
  };
  const scopeRef = useRef<SectionScope | undefined>(undefined);
  const onQuery = (q: string, scope?: SectionScope) => { scopeRef.current = scope; setQuery(q); setHit(0); };
  /**
   * The match to show first, in the scope's page: the guide's own mention of the item when the provider marks one (`itemMention`),
   * else the last match (the first is usually the page's own summary table); 0 for a search typed by hand.
   */
  const firstHit = () => {
    const scope = scopeRef.current;
    scopeRef.current = undefined;
    if (scope?.page === undefined) return 0;
    if (mode === 'contents') {
      const before = counts.slice(0, scope.page).reduce((a, b) => a + b, 0);
      const own = itemMention ? firstMatchUnder(pages[scope.page]!.html, query, itemMention) : -1;
      return own >= 0 ? before + own : Math.max(0, before + counts[scope.page]! - 1);
    }
    const section = frame.current?.contentDocument?.getElementById(pageAnchor(scope.page));
    const inside = marks.current.flatMap((m, n) => (section?.contains(m) ? [n] : []));
    return inside.find((n) => itemMention && marks.current[n]!.closest(itemMention)) ?? inside.at(-1) ?? 0;
  };
  useEffect(() => {
    if (mode === 'scroll') { fill.current?.finish().then(() => { setScrollTotal(remark()); if (marks.current.length) showHit(firstHit()); }); return; }
    if (page !== null) remark();
    if (total) showHit(firstHit());
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  const sectionEl = (i: number, hash?: string) => {
    const sec = frame.current?.contentDocument?.getElementById(pageAnchor(i));
    return (hash && sec?.querySelector(`[id="${CSS.escape(decodeURIComponent(hash))}"]`)) || sec;
  };

  const go = (i: number, hash?: string) => {
    if (mode === 'scroll') { fill.current?.ensure(i); return scrollToInFrame(frame.current, sectionEl(i, hash)); }
    pending.current = { page: i, hash };
    setPage(i);
    if (!hash) window.scrollTo({ top: 0 });
  };

  // Bookmark jump: page + fraction through it.
  useEffect(() => {
    if (!jump) return;
    const p = jump.pos.page ?? 0, frac = jump.pos.frac ?? 0;
    if (mode === 'scroll') { fill.current?.ensure(p); scrollToFrac(frame.current, frac, sectionEl(p) as HTMLElement | null); return; }
    if (!frac) { go(p); return; }
    if (page === p) { scrollToFrac(frame.current, frac); return; }
    pending.current = { page: p, frac };
    setPage(p);
  }, [jump]); // eslint-disable-line react-hooks/exhaustive-deps

  const onLink = (href: string) => {
    const i = findPage(pages, href);
    if (i < 0) return chrome.onLink?.(href) ?? false;
    go(i, href.split('#')[1]);
    return true;
  };

  // Contents mode: after a page renders, jump to the #fragment a link asked for. Layout effect: see HtmlFrame's load listener.
  useLayoutEffect(() => {
    const f = frame.current;
    if (!f || mode !== 'contents' || page === null) return;
    const done = () => {
      const p = pending.current;
      pending.current = null;
      if (query) remark();
      if (p?.hit !== undefined) scrollToInFrame(f, focusMark(marks.current, p.hit));
      else if (p?.hash && f.contentDocument) scrollToInFrame(f, findAnchor(f.contentDocument, p.hash));
      else if (p?.frac) scrollToFrac(f, p.frac);
      restored.current = true;
    };
    f.addEventListener('load', done);
    return () => f.removeEventListener('load', done);
  }, [mode, page, query]); // eslint-disable-line react-hooks/exhaustive-deps

  // Track the reading position. Scroll mode: which page is at the top of the viewport, and how far into it.
  useEffect(() => {
    const onScroll = () => {
      if (scrubbing()) return;
      const f = frame.current;
      const d = f?.contentDocument;
      if (!f || !d) return;
      if (mode === 'contents') { if (page !== null && restored.current) onPosition({ page, frac: fracInFrame(f) }); return; }
      const secs = Array.from(d.querySelectorAll<HTMLElement>('section.gs-page'));
      const at = sectionAt(secs, stickyOffset() - f.getBoundingClientRect().top);
      setCurrent(at);
      fill.current?.ensure(at);
      if (restored.current) onPosition({ page: at, frac: fracInFrame(f, secs[at]) });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [mode, page, onPosition]);

  const switchMode = (m: PageMode) => {
    const from = mode === 'scroll' ? current : page ?? 0;
    setMode(m);
    if (m === 'contents') setPage(from);
    else pending.current = { page: from };
  };

  // Scroll mode: once the first sections are on screen, restore the page we came from.
  const onScrollReady = () => {
    const p = pending.current;
    pending.current = null;
    if (query) fill.current?.finish().then(() => setScrollTotal(remark()));
    const sec = p && (sectionEl(p.page) as HTMLElement | null);
    if (p?.frac) scrollToFrac(frame.current, p.frac, sec);
    else if (p && p.page > 0) scrollToInFrame(frame.current, sec);
    restored.current = true;
  };

  const groups = useMemo(() => {
    const out: Array<{ group?: string; items: number[] }> = [];
    pages.forEach((p, i) => {
      const last = out.at(-1);
      if (last && last.group === p.group) last.items.push(i);
      else out.push({ group: p.group, items: [i] });
    });
    return out;
  }, [pages]);

  const entries = groups.flatMap((g) => [...(g.group ? [{ label: g.group, heading: true }] : []), ...g.items.map((i) => ({ label: pages[i]!.title, indent: !!g.group }))]);
  const pageOfEntry = groups.flatMap((g) => [...(g.group ? [-1] : []), ...g.items]);

  // Ticks only where one scrollbar spans every page; in pages mode it scrubs within the page.
  const chapters = useMemo(() => (mode === 'scroll' ? {
    labels: pages.map((p) => p.title),
    offsets: () => {
      const top = window.scrollY + frame.current!.getBoundingClientRect().top - stickyOffset();
      return Array.from(frame.current!.contentDocument?.querySelectorAll<HTMLElement>('section.gs-page') ?? [], (sec) => top + sec.offsetTop);
    },
  } : undefined), [mode, pages]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="paged">
      <ReaderBar
        chrome={chrome}
        find={{ total, index: hit, onQuery, onStep: (d) => showHit(wrap(hit + d, total)) }}
        chapters={chapters}
        pager={mode === 'contents' && page !== null ? {
          prev: page > 0 ? () => go(page - 1) : undefined,
          next: page < pages.length - 1 ? () => go(page + 1) : undefined,
        } : undefined}
        extras={{
          contents: {
            entries,
            current: pageOfEntry.indexOf(mode === 'scroll' ? current : page ?? -2),
            onPick: (k) => go(pageOfEntry[k]!),
          },
          pageMode: { value: mode, set: switchMode },
        }}
      />
      {mode === 'scroll' && <HtmlFrame html={joined} bodies={bodies} local={local} css={css} fontSize={fontSize} onLink={onLink} onReady={onScrollReady} frameRef={frame} fillRef={fill} />}
      {mode === 'contents' && page === null && (
        <div className="toc">
          <p><small>{pages.length} pages</small></p>
          {groups.map((g, gi) => (
            <section key={gi}>
              {g.group && <h4>{g.group}</h4>}
              <ol start={g.items[0]! + 1}>
                {g.items.map((i) => <li key={i}><a href="#" onClick={(e) => { e.preventDefault(); go(i); }}>{pages[i]!.title}</a></li>)}
              </ol>
            </section>
          ))}
        </div>
      )}
      {mode === 'contents' && page !== null && (
        <>
          <h2 className="page-title">{pages[page]!.title}</h2>
          <HtmlFrame html={pageHtml} local={local} css={css} fontSize={fontSize} onLink={onLink} frameRef={frame} />
        </>
      )}
    </div>
  );
}

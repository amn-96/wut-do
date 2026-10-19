import { type GuidePage, findPage, joinPages, pageAnchor } from '@guide-shelf/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { HtmlFrame, findAnchor, scrollToInFrame } from './HtmlFrame';

export type PageMode = 'contents' | 'scroll';

/**
 * Multi-page guide. "contents": table of contents, then one page at a time with prev/next. "scroll": every page joined into one
 * continuous document with a jump-to menu that follows the reading position. Links between pages stay inside the guide.
 */
export function PagedReader({ pages, fontSize, mode, setMode }: { pages: GuidePage[]; fontSize: number; mode: PageMode; setMode: (m: PageMode) => void }) {
  const [page, setPage] = useState<number | null>(null); // contents mode: null = TOC
  const [current, setCurrent] = useState(0); // scroll mode: page in view
  const frame = useRef<HTMLIFrameElement>(null);
  const pending = useRef<{ page: number; hash?: string } | null>(null);
  const joined = useMemo(() => (mode === 'scroll' ? joinPages(pages) : ''), [mode, pages]);

  const sectionEl = (i: number, hash?: string) => {
    const sec = frame.current?.contentDocument?.getElementById(pageAnchor(i));
    return (hash && sec?.querySelector(`[id="${CSS.escape(decodeURIComponent(hash))}"]`)) || sec;
  };

  const go = (i: number, hash?: string) => {
    if (mode === 'scroll') return scrollToInFrame(frame.current, sectionEl(i, hash));
    pending.current = { page: i, hash };
    setPage(i);
    if (!hash) window.scrollTo({ top: 0 });
  };

  const onLink = (href: string) => {
    const i = findPage(pages, href);
    if (i < 0) return false;
    go(i, href.split('#')[1]);
    return true;
  };

  // Contents mode: after a page renders, jump to the #fragment a link asked for.
  useEffect(() => {
    const f = frame.current;
    if (!f || mode !== 'contents' || page === null) return;
    const done = () => {
      const p = pending.current;
      pending.current = null;
      if (p?.hash && f.contentDocument) scrollToInFrame(f, findAnchor(f.contentDocument, p.hash));
    };
    f.addEventListener('load', done);
    return () => f.removeEventListener('load', done);
  }, [mode, page]);

  // Scroll mode: track which page is at the top of the viewport.
  useEffect(() => {
    if (mode !== 'scroll') return;
    const onScroll = () => {
      const f = frame.current;
      const d = f?.contentDocument;
      if (!f || !d) return;
      const y = 60 - f.getBoundingClientRect().top;
      let at = 0;
      d.querySelectorAll<HTMLElement>('section.gs-page').forEach((s, i) => { if (s.offsetTop <= y) at = i; });
      setCurrent(at);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [mode]);

  const switchMode = (m: PageMode) => {
    const from = mode === 'scroll' ? current : page ?? 0;
    setMode(m);
    if (m === 'contents') setPage(from);
    else pending.current = { page: from };
  };

  // Scroll mode: once the joined document loads, restore the page we came from.
  useEffect(() => {
    const f = frame.current;
    if (!f || mode !== 'scroll') return;
    const done = () => { const p = pending.current; pending.current = null; if (p && p.page > 0) scrollToInFrame(f, sectionEl(p.page)); };
    f.addEventListener('load', done);
    return () => f.removeEventListener('load', done);
  }, [mode, joined]);

  const groups = useMemo(() => {
    const out: Array<{ group?: string; items: number[] }> = [];
    pages.forEach((p, i) => {
      const last = out.at(-1);
      if (last && last.group === p.group) last.items.push(i);
      else out.push({ group: p.group, items: [i] });
    });
    return out;
  }, [pages]);

  const jump = (
    <select value={mode === 'scroll' ? current : page ?? ''} onChange={(e) => go(Number(e.target.value))} aria-label="Jump to page">
      {mode === 'contents' && page === null && <option value="">Jump to…</option>}
      {groups.map((g, gi) => (
        <optgroup key={gi} label={g.group ?? 'Start'}>
          {g.items.map((i) => <option key={i} value={i}>{pages[i]!.title}</option>)}
        </optgroup>
      ))}
    </select>
  );

  const pager = page !== null && (
    <div className="pager">
      <button disabled={page === 0} onClick={() => go(page - 1)}>‹ prev</button>
      <button onClick={() => { setPage(null); window.scrollTo({ top: 0 }); }}>contents</button>
      <span>{page + 1} / {pages.length}</span>
      <button disabled={page === pages.length - 1} onClick={() => go(page + 1)}>next ›</button>
    </div>
  );

  return (
    <div className="paged">
      <div className="paged-bar">
        <span className="seg">
          <button className={mode === 'contents' ? 'on' : ''} onClick={() => switchMode('contents')}>Pages</button>
          <button className={mode === 'scroll' ? 'on' : ''} onClick={() => switchMode('scroll')}>Scroll</button>
        </span>
        {jump}
      </div>
      {mode === 'scroll' && <HtmlFrame html={joined} fontSize={fontSize} onLink={onLink} frameRef={frame} />}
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
          {pager}
          <h2 className="page-title">{pages[page]!.title}</h2>
          <HtmlFrame html={pages[page]!.html} fontSize={fontSize} onLink={onLink} frameRef={frame} />
          {pager}
        </>
      )}
    </div>
  );
}

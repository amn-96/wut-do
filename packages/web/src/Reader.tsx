import { type Bookmark, type ContentService, type GuidePage, type ViewDoc, localizeImages, summarizeGuide } from '@guide-shelf/core';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FindBar, wrap } from './FindBar';
import { HtmlFrame, fracInFrame, scrollToFrac, scrollToInFrame } from './HtmlFrame';
import { ImageReader } from './ImageReader';
import { PagedReader } from './PagedReader';
import { TextReader } from './TextReader';
import { focusMark, markAll } from './find';
import { type Jump, type Position, useLocalUrls, usePosition } from './position';
import type { Settings } from './settings';

const FONT_MIN = 10, FONT_MAX = 28;

/** Bookmark name: the author's nearest contents heading for text, the page title for multi-page guides, else line/percent. */
function labelFor(doc: ViewDoc, pos: Position): string {
  const pct = (f?: number) => `${Math.round((f ?? 0) * 100)}%`;
  if (doc.kind === 'text') {
    const line = pos.line ?? 0;
    const head = doc.toc.filter((e) => e.line !== null && e.line <= line).at(-1);
    return head ? `${head.title} (line ${line + 1})` : `Line ${line + 1}`;
  }
  if (doc.kind === 'pages') {
    const p = doc.pages[pos.page ?? 0];
    return `${p?.title ?? `Page ${(pos.page ?? 0) + 1}`}${(pos.frac ?? 0) > 0.02 ? ` · ${pct(pos.frac)}` : ''}`;
  }
  return `${pct(pos.frac)} through`;
}

/** Renders any ViewDoc. Knows nothing about which site the guide came from. */
export function Reader({ doc, title, guideKey, service, settings, setSettings, onBack }: { doc: ViewDoc; title: string; guideKey: string; service: ContentService; settings: Settings; setSettings: (s: Settings) => void; onBack: () => void }) {
  const [summary, setSummary] = useState('');
  const [err, setErr] = useState('');
  const [initial, savePosition] = usePosition(guideKey);
  const here = useRef<Position>(initial ?? {});
  const save = useCallback((p: Position) => { here.current = p; savePosition(p); }, [savePosition]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [showBookmarks, setShowBookmarks] = useState(false);
  const [jump, setJump] = useState<Jump>();
  useEffect(() => { service.markRead(guideKey); service.bookmarks(guideKey).then(setBookmarks); }, [service, guideKey]);
  const addBookmark = async (pos: Position, label = labelFor(doc, pos)) => { await service.addBookmark(guideKey, { label, pos }); setBookmarks(await service.bookmarks(guideKey)); };
  const removeBookmark = async (id: string) => { await service.removeBookmark(guideKey, id); setBookmarks(await service.bookmarks(guideKey)); };
  const goTo = (pos: Position) => { setJump({ pos, n: Date.now() }); setShowBookmarks(false); };
  // Contents entries that can be bookmarked directly: the author's located TOC entries, or the pages of a multi-page guide.
  const sections: Array<{ label: string; pos: Position }> =
    doc.kind === 'text' ? doc.toc.flatMap((e) => (e.line === null ? [] : [{ label: e.title, pos: { line: e.line } }]))
    : doc.kind === 'pages' ? doc.pages.map((p, i) => ({ label: p.title, pos: { page: i, frac: 0 } }))
    : [];
  const urls = useLocalUrls(doc.assets);
  const local = (u: string) => urls.get(u);
  const html = useMemo(() => (doc.kind === 'html' ? localizeImages(doc.html, local) : ''), [doc, urls]); // eslint-disable-line react-hooks/exhaustive-deps
  const pages = useMemo<GuidePage[]>(() => (doc.kind === 'pages' ? doc.pages.map((p) => ({ ...p, html: localizeImages(p.html, local) })) : []), [doc, urls]); // eslint-disable-line react-hooks/exhaustive-deps
  const font = (d: number) => setSettings({ ...settings, fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, settings.fontSize + d)) });
  const summarize = async () => {
    if (doc.kind !== 'text') return;
    setErr('');
    try { setSummary(await summarizeGuide(settings.ai, doc.raw)); } catch (e) { setErr(String((e as Error).message ?? e)); }
  };
  // Lives in each reader's sticky bar, so it is reachable mid-guide.
  const fontControls = (
    <>
      <span className="font-size">
        <button onClick={() => font(-1)} disabled={settings.fontSize <= FONT_MIN} aria-label="Smaller text">A−</button>
        <button onClick={() => font(1)} disabled={settings.fontSize >= FONT_MAX} aria-label="Larger text">A+</button>
      </span>
      <button className={showBookmarks ? 'on' : ''} onClick={() => setShowBookmarks(!showBookmarks)} aria-expanded={showBookmarks} aria-label="Bookmarks">
        🔖{bookmarks.length || ''}
      </button>
      {showBookmarks && (
        <div className="bm-panel">
          <div className="bm-add">
            <button onClick={() => addBookmark(here.current)}>+ Bookmark here</button>
            {sections.length > 0 && (
              <select value="" onChange={(e) => { const s = sections[Number(e.target.value)]; if (s) addBookmark(s.pos, s.label); }} aria-label="Bookmark a section">
                <option value="">Bookmark a section…</option>
                {sections.map((s, i) => <option key={i} value={i}>{s.label}</option>)}
              </select>
            )}
          </div>
          {bookmarks.length === 0 ? <small>No bookmarks yet.</small> : (
            <ul>{bookmarks.map((b) => (
              <li key={b.id}>
                <a href="#" onClick={(e) => { e.preventDefault(); goTo(b.pos); }}>{b.label}</a>{' '}
                <button onClick={() => removeBookmark(b.id)} aria-label={`Remove bookmark ${b.label}`}>✕</button>
              </li>
            ))}</ul>
          )}
        </div>
      )}
    </>
  );
  return (
    <div>
      <div className="reader-head">
        <button onClick={onBack}>← back</button>
        {doc.kind === 'text' && <button onClick={summarize}>Summarize (AI)</button>}
      </div>
      <h3>{title}</h3>
      {err && <p className="err">{err}</p>}
      {summary && <pre className="summary">{summary}</pre>}
      {doc.kind === 'text' ? (
        <TextReader doc={doc} fontSize={settings.fontSize} guideKey={guideKey} initial={initial} onPosition={save} controls={fontControls} jump={jump} />
      ) : doc.kind === 'pages' ? (
        <PagedReader pages={pages} fontSize={settings.fontSize} mode={settings.pageMode} setMode={(pageMode) => setSettings({ ...settings, pageMode })} initial={initial} onPosition={save} controls={fontControls} jump={jump} />
      ) : doc.kind === 'image' ? (
        <ImageReader images={doc.images} urls={urls} />
      ) : (
        <HtmlReader html={html} fontSize={settings.fontSize} initial={initial} onPosition={save} controls={fontControls} jump={jump} />
      )}
    </div>
  );
}

/** Single-page site HTML with in-guide find. Navigation is the author's own TOC links inside the page. */
function HtmlReader({ html, fontSize, initial, onPosition, controls, jump }: { html: string; fontSize: number; initial?: Position; onPosition: (p: Position) => void; controls: ReactNode; jump?: Jump }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const marks = useRef<HTMLElement[]>([]);
  const restored = useRef(false);
  const [total, setTotal] = useState(0);
  const [cur, setCur] = useState(0);
  const show = (i: number) => { setCur(i); scrollToInFrame(frame.current, focusMark(marks.current, i)); };
  const onQuery = (q: string) => {
    const d = frame.current?.contentDocument;
    if (!d) return;
    marks.current = markAll(d, q);
    setTotal(marks.current.length);
    if (marks.current.length) show(0); else setCur(0);
  };
  const onReady = () => {
    if (!restored.current && initial?.frac) scrollToFrac(frame.current, initial.frac);
    restored.current = true;
  };
  useEffect(() => { if (jump) scrollToFrac(frame.current, jump.pos.frac ?? 0); }, [jump]);
  useEffect(() => {
    const on = () => { if (restored.current) onPosition({ page: 0, frac: fracInFrame(frame.current) }); };
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [onPosition]);
  return (
    <>
      <div className="reader-bar"><FindBar total={total} index={cur} onQuery={onQuery} onStep={(dlt) => show(wrap(cur + dlt, total))} />{controls}</div>
      <HtmlFrame html={html} fontSize={fontSize} frameRef={frame} onReady={onReady} />
    </>
  );
}

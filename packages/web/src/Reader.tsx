import { type Bookmark, type ContentService, type GuidePage, type SavedGuide, type ViewDoc, localizeImages } from '@guide-shelf/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { wrap } from './FindBar';
import { HtmlFrame, fracInFrame, scrollToFrac, scrollToInFrame } from './HtmlFrame';
import { Icon } from './Icon';
import { ImageReader } from './ImageReader';
import { PagedReader } from './PagedReader';
import { type Chrome, ReaderBar } from './ReaderBar';
import { Sheet } from './Sheet';
import { TextReader } from './TextReader';
import { focusMark, markAll } from './find';
import { type Jump, type Position, useLocalUrls } from './position';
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
export function Reader({ doc, saved, title, guideKey, service, settings, setSettings, onBack }: { doc: ViewDoc; saved?: SavedGuide; title: string; guideKey: string; service: ContentService; settings: Settings; setSettings: (s: Settings) => void; onBack: () => void }) {
  const initial = saved?.position;
  const here = useRef<Position>(initial ?? {});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const save = useCallback((p: Position) => { here.current = p; clearTimeout(timer.current); timer.current = setTimeout(() => service.savePosition(guideKey, p), 400); }, [service, guideKey]);
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [sheet, setSheet] = useState<'size' | 'bookmarks' | null>(null);
  const [jump, setJump] = useState<Jump>();
  useEffect(() => { service.markRead(guideKey); service.bookmarks(guideKey).then(setBookmarks); }, [service, guideKey]);
  const addBookmark = async (pos: Position, label = labelFor(doc, pos)) => { await service.addBookmark(guideKey, { label, pos }); setBookmarks(await service.bookmarks(guideKey)); };
  const removeBookmark = async (id: string) => { await service.removeBookmark(guideKey, id); setBookmarks(await service.bookmarks(guideKey)); };
  const goTo = (pos: Position) => { setJump({ pos, n: Date.now() }); setSheet(null); };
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
  const controls = (
    <>
      <button className="icon-btn" onClick={() => setSheet('size')} aria-label="Text size"><Icon name="format_size" /></button>
      <button className="icon-btn" onClick={() => setSheet('bookmarks')} aria-label="Bookmarks"><Icon name="bookmark" />{bookmarks.length > 0 && <small className="badge">{bookmarks.length}</small>}</button>
      {sheet === 'size' && (
        <Sheet title="Text size" onClose={() => setSheet(null)}>
          <div className="size-row">
            <button className="icon-btn" onClick={() => font(-1)} disabled={settings.fontSize <= FONT_MIN} aria-label="Smaller text"><Icon name="text_decrease" /></button>
            <input type="range" min={FONT_MIN} max={FONT_MAX} value={settings.fontSize} onChange={(e) => font(Number(e.target.value) - settings.fontSize)} aria-label="Text size" />
            <button className="icon-btn" onClick={() => font(1)} disabled={settings.fontSize >= FONT_MAX} aria-label="Larger text"><Icon name="text_increase" /></button>
          </div>
        </Sheet>
      )}
      {sheet === 'bookmarks' && (
        <Sheet title="Bookmarks" onClose={() => setSheet(null)}>
          <div className="bm-add">
            <button className="tonal" onClick={() => addBookmark(here.current)}><Icon name="add" />Bookmark here</button>
            {sections.length > 0 && (
              <select value="" onChange={(e) => { const sec = sections[Number(e.target.value)]; if (sec) addBookmark(sec.pos, sec.label); }} aria-label="Bookmark a section">
                <option value="">Bookmark a section…</option>
                {sections.map((sec, i) => <option key={i} value={i}>{sec.label}</option>)}
              </select>
            )}
          </div>
          {bookmarks.length === 0 ? <p className="note">No bookmarks yet.</p> : (
            <ul className="contents">{bookmarks.map((b) => (
              <li key={b.id} className="bm">
                <button className="row" onClick={() => goTo(b.pos)}>{b.label}</button>
                <button className="icon-btn" onClick={() => removeBookmark(b.id)} aria-label={`Remove bookmark ${b.label}`}><Icon name="delete" /></button>
              </li>
            ))}</ul>
          )}
        </Sheet>
      )}
    </>
  );
  const chrome: Chrome = { title, onBack, mode: settings.readerBar, controls };
  return (
    <div className="reader">
      {doc.kind === 'text' ? (
        <TextReader doc={doc} fontSize={settings.fontSize} initial={initial} reflow={saved?.reflow ?? false} onReflow={(on) => service.setReflow(guideKey, on)} onPosition={save} chrome={chrome} jump={jump} />
      ) : doc.kind === 'pages' ? (
        <PagedReader pages={pages} fontSize={settings.fontSize} mode={settings.pageMode} setMode={(pageMode) => setSettings({ ...settings, pageMode })} initial={initial} onPosition={save} chrome={chrome} jump={jump} />
      ) : doc.kind === 'image' ? (
        <ImageReader images={doc.images} urls={urls} chrome={chrome} />
      ) : (
        <HtmlReader html={html} fontSize={settings.fontSize} initial={initial} onPosition={save} chrome={chrome} jump={jump} />
      )}
    </div>
  );
}

/** Single-page site HTML with in-guide find. Navigation is the author's own TOC links inside the page. */
function HtmlReader({ html, fontSize, initial, onPosition, chrome, jump }: { html: string; fontSize: number; initial?: Position; onPosition: (p: Position) => void; chrome: Chrome; jump?: Jump }) {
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
      <ReaderBar chrome={chrome} find={{ total, index: cur, onQuery, onStep: (d) => show(wrap(cur + d, total)) }} />
      <HtmlFrame html={html} fontSize={fontSize} frameRef={frame} onReady={onReady} />
    </>
  );
}

import { type Bookmark, type ContentService, type SavedGuide, type SectionScope, type ViewDoc, scopeOf } from '@wutdo/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AiSummary } from './AiSummary';
import { wrap } from './FindBar';
import { HtmlFrame, fracInFrame, scrollToFrac, scrollToInFrame } from './HtmlFrame';
import { ImageReader } from './ImageReader';
import { PagedReader } from './PagedReader';
import { type Chrome, ReaderBar } from './ReaderBar';
import type { PanelProps } from './ReaderPanel';
import { scrubbing } from './ScrubBar';
import { setScreenBrightness } from './brightness';
import { TextReader } from './TextReader';
import { focusMark, markAll } from './find';
import { onBackground } from './lifecycle';
import { type Jump, type Position, useLocalUrls } from './position';
import { type Settings, aiConfigured } from './settings';
import { useSummaries } from './summaries';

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

const PLACE_PAUSE_MS = 10_000;
const PLACE_GAP_MS = 5 * 60_000;

/** Renders any ViewDoc. Knows nothing about which site the guide came from. */
export function Reader({ doc, saved, title, guideKey, service, settings, setSettings, onBack }: { doc: ViewDoc; saved?: SavedGuide; title: string; guideKey: string; service: ContentService; settings: Settings; setSettings: (s: Settings) => void; /** `synced` settles when the reading state has reached the hub, or failed to. */ onBack: (synced: Promise<void>) => void }) {
  const initial = saved?.position;
  const here = useRef<Position>(initial ?? {});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const pause = useRef<ReturnType<typeof setTimeout>>(undefined);
  const placeSentAt = useRef(0);
  const flush = useCallback(async () => {
    if (!timer.current) return;
    clearTimeout(timer.current);
    timer.current = undefined;
    await service.savePosition(guideKey, here.current);
  }, [service, guideKey]);
  const save = useCallback((p: Position) => {
    here.current = p;
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, 400);
    clearTimeout(pause.current);
    pause.current = setTimeout(() => {
      if (Date.now() - placeSentAt.current < PLACE_GAP_MS) return;
      placeSentAt.current = Date.now();
      void service.sync.sync(guideKey, 'place');
    }, PLACE_PAUSE_MS);
  }, [service, guideKey, flush]);
  useEffect(() => () => clearTimeout(pause.current), []);
  useEffect(() => onBackground(() => {
    clearTimeout(pause.current);
    void flush().then(() => service.sync.sync(guideKey, 'push', 2));
  }), [service, guideKey, flush]);
  const close = () => onBack(flush().then(() => service.sync.sync(guideKey)));
  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [jump, setJump] = useState<Jump>();
  useEffect(() => { setScreenBrightness(settings.brightness); }, [settings.brightness]);
  useEffect(() => () => { setScreenBrightness(null); }, []);
  useEffect(() => { service.markRead(guideKey); service.bookmarks(guideKey).then(setBookmarks); }, [service, guideKey]);
  const addBookmark = async (pos: Position) => { await service.addBookmark(guideKey, { label: labelFor(doc, pos), pos }); setBookmarks(await service.bookmarks(guideKey)); };
  const removeBookmark = async (id: string) => { await service.removeBookmark(guideKey, id); setBookmarks(await service.bookmarks(guideKey)); };
  const summaries = useSummaries({ service, guideKey, guideTitle: title, doc, settings, here });
  const local = useLocalUrls(doc.assets);
    const panel: PanelProps = {
    kind: doc.kind, settings, set: (patch) => setSettings({ ...settings, ...patch }), bookmarks,
    onAddBookmark: () => addBookmark(here.current), onRemoveBookmark: removeBookmark, onJump: (pos) => setJump({ pos, n: Date.now() }),
    summaries: doc.kind === 'image' ? undefined : { saved: summaries.saved, onOpen: summaries.show, onRemove: summaries.remove },
  };
  const [findReq, setFindReq] = useState<Chrome['findReq']>();
  const aiOn = aiConfigured(settings) && doc.kind !== 'image';
  const chrome: Chrome = {
    title, onBack: close, mode: settings.readerBar, panel, findReq,
    ai: aiOn ? summaries.start : undefined,
    floating: summaries.current ? { shown: !summaries.open, working: summaries.current.status === 'working', onOpen: summaries.reopen } : undefined,
  };
  return (
    <div className="reader" style={{ paddingInline: settings.readerMargin }}>
      {doc.kind === 'text' ? (
        <TextReader doc={doc} fontSize={settings.fontSize} initial={initial} reflow={saved?.reflow ?? false} onReflow={(on) => service.setReflow(guideKey, on)} onPosition={save} chrome={chrome} jump={jump} />
      ) : doc.kind === 'pages' ? (
        <PagedReader pages={doc.pages} local={local} css={doc.css} itemMention={doc.itemMention} fontSize={settings.fontSize} mode={settings.pageMode} setMode={(pageMode) => setSettings({ ...settings, pageMode })} initial={initial} onPosition={save} chrome={chrome} jump={jump} />
      ) : doc.kind === 'image' ? (
        <ImageReader images={doc.images} local={local} chrome={chrome} />
      ) : (
        <HtmlReader html={doc.html} local={local} css={doc.css} fontSize={settings.fontSize} initial={initial} onPosition={save} chrome={chrome} jump={jump} />
      )}
      {summaries.current && summaries.open && (
        <AiSummary
          summary={summaries.current}
          fromFab={summaries.fromFab}
          onFind={(item) => { summaries.minimize(); setFindReq({ q: item, n: Date.now(), scope: scopeOf(doc, summaries.current!.pos) }); }}
          onRegenerate={summaries.regenerate}
          onMinimize={summaries.minimize}
          onDismiss={summaries.dismiss}
        />
      )}
    </div>
  );
}

/** Single-page site HTML with in-guide find. Navigation is the author's own TOC links inside the page. */
function HtmlReader({ html, local, css, fontSize, initial, onPosition, chrome, jump }: { html: string; local: (url: string) => string | undefined; css?: string; fontSize: number; initial?: Position; onPosition: (p: Position) => void; chrome: Chrome; jump?: Jump }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const marks = useRef<HTMLElement[]>([]);
  const restored = useRef(false);
  const [total, setTotal] = useState(0);
  const [cur, setCur] = useState(0);
  const show = (i: number) => { setCur(i); scrollToInFrame(frame.current, focusMark(marks.current, i)); };
  const onQuery = (q: string, scope?: SectionScope) => {
    const d = frame.current?.contentDocument;
    if (!d) return;
    marks.current = markAll(d, q);
    setTotal(marks.current.length);
    const from = scope?.frac ?? 0;
    const first = scope ? Math.max(0, marks.current.findIndex((m) => m.getBoundingClientRect().top / (frame.current?.offsetHeight || 1) >= from)) : 0;
    if (marks.current.length) show(first); else setCur(0);
  };
  const onReady = () => {
    if (!restored.current && initial?.frac) scrollToFrac(frame.current, initial.frac);
    restored.current = true;
  };
  useEffect(() => { if (jump) scrollToFrac(frame.current, jump.pos.frac ?? 0); }, [jump]);
  useEffect(() => {
    const on = () => { if (restored.current && !scrubbing()) onPosition({ page: 0, frac: fracInFrame(frame.current) }); };
    window.addEventListener('scroll', on, { passive: true });
    return () => window.removeEventListener('scroll', on);
  }, [onPosition]);
  return (
    <>
      <ReaderBar chrome={chrome} find={{ total, index: cur, onQuery, onStep: (d) => show(wrap(cur + d, total)) }} />
      <HtmlFrame html={html} local={local} css={css} fontSize={fontSize} frameRef={frame} onReady={onReady} />
    </>
  );
}

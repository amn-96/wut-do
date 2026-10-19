import { type GuidePage, type ViewDoc, localizeImages, summarizeGuide } from '@guide-shelf/core';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { FindBar, wrap } from './FindBar';
import { HtmlFrame, fracInFrame, scrollToFrac, scrollToInFrame } from './HtmlFrame';
import { ImageReader } from './ImageReader';
import { PagedReader } from './PagedReader';
import { TextReader } from './TextReader';
import { focusMark, markAll } from './find';
import { type Position, useLocalUrls, usePosition } from './position';
import type { Settings } from './settings';

const FONT_MIN = 10, FONT_MAX = 28;

/** Renders any ViewDoc. Knows nothing about which site the guide came from. */
export function Reader({ doc, title, guideKey, settings, setSettings, onBack }: { doc: ViewDoc; title: string; guideKey: string; settings: Settings; setSettings: (s: Settings) => void; onBack: () => void }) {
  const [summary, setSummary] = useState('');
  const [err, setErr] = useState('');
  const [initial, save] = usePosition(guideKey);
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
    <span className="font-size">
      <button onClick={() => font(-1)} disabled={settings.fontSize <= FONT_MIN} aria-label="Smaller text">A−</button>
      <button onClick={() => font(1)} disabled={settings.fontSize >= FONT_MAX} aria-label="Larger text">A+</button>
    </span>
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
        <TextReader doc={doc} fontSize={settings.fontSize} guideKey={guideKey} initial={initial} onPosition={save} controls={fontControls} />
      ) : doc.kind === 'pages' ? (
        <PagedReader pages={pages} fontSize={settings.fontSize} mode={settings.pageMode} setMode={(pageMode) => setSettings({ ...settings, pageMode })} initial={initial} onPosition={save} controls={fontControls} />
      ) : doc.kind === 'image' ? (
        <ImageReader images={doc.images} urls={urls} />
      ) : (
        <HtmlReader html={html} fontSize={settings.fontSize} initial={initial} onPosition={save} controls={fontControls} />
      )}
    </div>
  );
}

/** Single-page site HTML with in-guide find. Navigation is the author's own TOC links inside the page. */
function HtmlReader({ html, fontSize, initial, onPosition, controls }: { html: string; fontSize: number; initial?: Position; onPosition: (p: Position) => void; controls: ReactNode }) {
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

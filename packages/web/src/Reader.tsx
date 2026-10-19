import { type ViewDoc, summarizeGuide } from '@guide-shelf/core';
import { useRef, useState } from 'react';
import { FindBar, wrap } from './FindBar';
import { HtmlFrame, scrollToInFrame } from './HtmlFrame';
import { PagedReader } from './PagedReader';
import { TextReader } from './TextReader';
import { focusMark, markAll } from './find';
import type { Settings } from './settings';

/** Renders any ViewDoc. Knows nothing about which site the guide came from. */
export function Reader({ doc, title, guideKey, settings, setSettings, onBack }: { doc: ViewDoc; title: string; guideKey: string; settings: Settings; setSettings: (s: Settings) => void; onBack: () => void }) {
  const [summary, setSummary] = useState('');
  const [err, setErr] = useState('');
  const summarize = async () => {
    if (doc.kind !== 'text') return;
    setErr('');
    try { setSummary(await summarizeGuide(settings.ai, doc.raw)); } catch (e) { setErr(String((e as Error).message ?? e)); }
  };
  return (
    <div>
      <button onClick={onBack}>← back</button>{' '}
      {doc.kind === 'text' && <button onClick={summarize}>Summarize (AI)</button>}
      <h3>{title}</h3>
      {err && <p className="err">{err}</p>}
      {summary && <pre className="summary">{summary}</pre>}
      {doc.kind === 'text' ? (
        <TextReader doc={doc} fontSize={settings.fontSize} guideKey={guideKey} />
      ) : doc.kind === 'pages' ? (
        <PagedReader pages={doc.pages} fontSize={settings.fontSize} mode={settings.pageMode} setMode={(pageMode) => setSettings({ ...settings, pageMode })} />
      ) : (
        <HtmlReader html={doc.html} fontSize={settings.fontSize} />
      )}
    </div>
  );
}

/** Single-page site HTML with in-guide find. Navigation is the author's own TOC links inside the page. */
function HtmlReader({ html, fontSize }: { html: string; fontSize: number }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const marks = useRef<HTMLElement[]>([]);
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
  return (
    <>
      <div className="reader-bar"><FindBar total={total} index={cur} onQuery={onQuery} onStep={(dlt) => show(wrap(cur + dlt, total))} /></div>
      <HtmlFrame html={html} fontSize={fontSize} frameRef={frame} />
    </>
  );
}

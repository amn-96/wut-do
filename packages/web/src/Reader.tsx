import { type ViewDoc, summarizeGuide } from '@guide-shelf/core';
import { useState } from 'react';
import type { Settings } from './settings';

/** Renders any ViewDoc. Knows nothing about which site the guide came from. */
export function Reader({ doc, title, settings, onBack }: { doc: ViewDoc; title: string; settings: Settings; onBack: () => void }) {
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
        <>
          <details><summary>Contents ({doc.toc.length})</summary><ul>{doc.toc.map((t) => <li key={t.line} style={{ marginLeft: (t.level - 1) * 12 }}>{t.title}</li>)}</ul></details>
          <article style={{ fontSize: settings.fontSize }}>
            {doc.blocks.map((b, i) => b.type === 'prose' ? <p key={i}>{b.text}</p> : <pre key={i}>{b.text}</pre>)}
          </article>
        </>
      ) : (
        // Sandboxed with no script/same-origin: scraped markup is untrusted.
        <iframe className="html-guide" sandbox="" srcDoc={`<base href="${doc.baseUrl}" target="_blank">${doc.html}`} title={title} />
      )}
    </div>
  );
}

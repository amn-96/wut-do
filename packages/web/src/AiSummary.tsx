import { SUMMARY_FORMAT, type AiConfig, type GuideSection, type GuideSummary, parseSummary, summaryMessages } from '@game-guide-duo/core';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { ask } from './ai';

type State = { status: 'working' } | { status: 'done'; reply: string } | { status: 'failed'; error: string };

/** Finished summaries for this session, so reopening a section does not ask the model again. */
const replies = new Map<string, string>();

/** The model's step-by-step reading of the section the reader is in. */
export function AiSummary({ cfg, prompt, gameTitle, guideKey, section, onClose }: { cfg: AiConfig; prompt: string; gameTitle: string; guideKey: string; section: GuideSection; onClose: () => void }) {
  const cacheKey = `${guideKey}\n${section.title}\n${section.text.length}\n${prompt}`;
  const [state, setState] = useState<State>(() => (replies.has(cacheKey) ? { status: 'done', reply: replies.get(cacheKey)! } : { status: 'working' }));
  const run = useRef(0);
  const generate = async () => {
    const mine = ++run.current;
    setState({ status: 'working' });
    try {
      const reply = (await ask(cfg, summaryMessages(prompt, gameTitle, section), section.trimmed, SUMMARY_FORMAT)).trim();
      if (mine !== run.current) return;
      replies.set(cacheKey, reply);
      setState({ status: 'done', reply: reply || 'The model returned nothing.' });
    } catch (e) {
      if (mine === run.current) setState({ status: 'failed', error: (e as Error).message });
    }
  };
  useEffect(() => { if (state.status === 'working') generate(); return () => { run.current++; }; }, []);

  return (
    <Sheet title={section.title ? `How to get through: ${section.title}` : 'How to get through this part'} onClose={onClose}>
      {state.status === 'working' && <p className="ai-working"><span className="spinner" />Reading the guide…</p>}
      {state.status === 'done' && <Reply text={state.reply} />}
      {state.status === 'failed' && <p className="note" role="alert">{state.error}</p>}
      {section.trimmed && state.status !== 'working' && <p className="row-meta">The section was long, so only the part around where you are was sent.</p>}
      {state.status !== 'working' && <div className="menu-actions"><button className="tonal" onClick={generate}><Icon name="refresh" />{state.status === 'failed' ? 'Try again' : 'Regenerate'}</button></div>}
    </Sheet>
  );
}

const Reply = ({ text }: { text: string }) => {
  const summary = parseSummary(text);
  return summary ? <Summary {...summary} /> : <p className="ai-reply">{text}</p>;
};

function Summary({ key_items, summary, steps }: GuideSummary) {
  return (
    <div className="ai-reply">
      {key_items.length > 0 && <><h3>Key items</h3><ul>{key_items.map((k) => <li key={k.item}><b>{k.item}</b>: {k.location}</li>)}</ul></>}
      <h3>Summary</h3>
      <p>{summary}</p>
      <h3>Steps</h3>
      <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
    </div>
  );
}

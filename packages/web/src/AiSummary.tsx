import { type GuideSummary, isWalkthrough, parseSummary } from '@wutdo/core';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import type { CurrentSummary } from './summaries';

/** Selector of the floating button the sheet shrinks into and opens out of. */
export const AI_FAB = '.ai-fab';

/** The model's reading of the section the reader is in: steps for a walkthrough, else a plain summary. Key items found in the guide are buttons that jump to them. */
export function AiSummary({ summary, fromFab, onFind, onRegenerate, onMinimize, onDismiss }: { summary: CurrentSummary; fromFab: boolean; onFind: (item: string) => void; onRegenerate: () => void; onMinimize: () => void; onDismiss: () => void }) {
  const { status, reply, error, linked, trimmed } = summary;
  const parsed = reply ? parseSummary(reply) : undefined;
  return (
    <Sheet title={`${parsed && !isWalkthrough(parsed) ? 'Summary' : 'How to get through'}: ${summary.title}`} onClose={onMinimize} onX={onDismiss} shrinkTo={AI_FAB} growFrom={fromFab}>
      {status === 'working' && <p className="ai-working"><span className="spinner" />Reading the guide…</p>}
      {status === 'done' && (parsed ? <Summary {...parsed} linked={linked} onFind={onFind} /> : <p className="ai-reply">{reply || 'The model returned nothing.'}</p>)}
      {status === 'failed' && <p className="note" role="alert">{error}</p>}
      {trimmed && status !== 'working' && <p className="row-meta">The section was long, so only the part around where you are was sent.</p>}
      {status !== 'working' && <div className="menu-actions"><button className="tonal" onClick={onRegenerate}><Icon name="refresh" />{status === 'failed' ? 'Try again' : 'Regenerate'}</button></div>}
    </Sheet>
  );
}

export function Summary({ linked, onFind, ...reply }: GuideSummary & { linked: string[]; onFind: (item: string) => void }) {
  const { key_items, summary, steps } = reply;
  if (!isWalkthrough(reply)) return <div className="ai-reply"><h3>Summary</h3><p>{summary}</p></div>;
  return (
    <div className="ai-reply">
      {key_items.length > 0 && (
        <>
          <h3>Key items</h3>
          <ul className="ai-items">
            {key_items.map((k) => (
              <li key={k.item}>
                {linked.includes(k.item) ? <button className="ai-chip" onClick={() => onFind(k.item)} aria-label={`Find ${k.item} in the guide`}>{k.item}<Icon name="search" /></button> : <b>{k.item}</b>}
                <span>{k.location}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Summary</h3>
      <p>{summary}</p>
      <h3>Steps</h3>
      <ol>{steps.map((step, i) => <li key={i}>{step}</li>)}</ol>
    </div>
  );
}

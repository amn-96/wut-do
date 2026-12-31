import { type SavedPassage, citationParts } from '@wutdo/core';
import { Fragment } from 'react';
import { AI_FAB } from './AiSummary';
import type { GuideSearchState } from './passages';
import { Icon } from './Icon';
import { onDevice } from './localAi';
import { Sheet } from './Sheet';

/** Ask a question about the open guide: the passages that match, then an answer drawn from them. Passages jump to their spot. A saved search shows the same without a model. */
export function GuideSearch({ state, draft, onDraft, available, notSetUp, fromFab, onSearch, onOpenPassage, onSettings, onMinimize, onDismiss }: { state: GuideSearchState; /** The question box; kept outside so minimizing does not lose it. */ draft: string; onDraft: (question: string) => void; available: boolean; /** Why this device cannot embed yet. */ notSetUp?: string; fromFab: boolean; onSearch: (question: string) => void; onOpenPassage: (passage: SavedPassage) => void; /** Absent where the model is set on the hub alone. */ onSettings?: () => void; onMinimize: () => void; onDismiss: () => void }) {
  const { status, progress, passages, answer, error } = state;
  const busy = ['embedding', 'searching', 'answering'].includes(status);
  const settingsButton = onSettings && <div className="menu-actions"><button className="tonal" onClick={onSettings}><Icon name="settings" />Open settings</button></div>;
  if (!available && !answer) {
    return (
      <Sheet title="Search this guide" onClose={onMinimize}>
        <p className="note" role="alert">{notSetUp ?? `Guide search needs an embedding model. ${onDevice ? 'Download the on-device model in Settings > Integrations > AI Providers, or name a server model there.' : onSettings ? 'Add its name in Settings > Integrations > AI Providers, or set OPENAI_EMBEDDING_MODEL on the hub.' : 'Set OPENAI_EMBEDDING_MODEL on the hub.'}`}</p>
        {settingsButton}
      </Sheet>
    );
  }
  return (
    <Sheet title="Search this guide" onClose={onMinimize} onX={onDismiss} shrinkTo={AI_FAB} growFrom={fromFab}>
      {available ? <form className="guide-ask" onSubmit={(e) => { e.preventDefault(); if (draft.trim() && !busy) onSearch(draft.trim()); }}>
        <textarea
          className="input"
          rows={1}
          enterKeyHint="search"
          autoFocus={!passages.length && !busy}
          value={draft}
          onChange={(e) => onDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }}
          placeholder="Where do I find…"
          aria-label="Question about this guide"
        />
        <button className="filled" disabled={busy || !draft.trim()}><Icon name="search" />Search</button>
      </form> : <p className="asked">{state.question}</p>}
      {status === 'embedding' && (
        <>
          <p className="note" role="status">Preparing this guide for search, {Math.round(progress * 100)}%. This is needed once.</p>
          <div className="meter"><div style={{ width: `${progress * 100}%` }} /></div>
        </>
      )}
      {status === 'searching' && <p className="ai-working"><span className="spinner" />Searching…</p>}
      {status === 'answering' && <p className="ai-working"><span className="spinner" />Reading the passages…</p>}
      {status === 'failed' && <><p className="note" role="alert">{error}</p>{settingsButton}</>}
      {answer && <p className="ai-reply"><Cited answer={answer} passages={passages} onOpen={onOpenPassage} /></p>}
      {passages.length > 0 && (
        <ul className="passages" aria-label="Passages">
          {passages.map((passage, i) => (
            <li key={i}>
              <button className="row" onClick={() => onOpenPassage(passage)}>
                <span className="row-main"><span className="row-title">{passage.n && `${passage.n}. `}{passage.heading || 'In this guide'}</span><span className="row-meta">{passage.snippet}</span></span>
                {passage.used && <span className="cited">Used</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Sheet>
  );
}

/** The answer with its "[2]"s as chips that open that passage. Numbers that lead nowhere stay text. */
const Cited = ({ answer, passages, onOpen }: { answer: string; passages: SavedPassage[]; onOpen: (passage: SavedPassage) => void }) => citationParts(answer).map((part, i) => (
  <Fragment key={i}>
    {typeof part === 'string' ? part : part.map((n) => {
      const passage = passages.find((p) => p.n === n);
      return passage ? <button key={n} className="ai-chip cite" onClick={() => onOpen(passage)} aria-label={`Go to passage ${n}`}>{n}</button> : `[${n}]`;
    })}
  </Fragment>
));

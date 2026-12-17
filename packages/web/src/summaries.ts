import { type ContentService, DEFAULT_SUMMARY_PROMPT, SUMMARY_FORMAT, type SavedSummary, type ViewDoc, linkableItems, parseSummary, sectionAt, summaryMessages } from '@game-guide-duo/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { aiConfig, ask } from './ai';
import type { Position } from './position';
import type { Settings } from './settings';

/** The summary the reader is working with: being generated, or opened from the saved ones. */
export interface CurrentSummary {
  id?: string;
  title: string;
  pos: Position;
  status: 'working' | 'done' | 'failed';
  reply?: string;
  linked: string[];
  trimmed: boolean;
  error?: string;
}

/**
 * AI summaries of the open guide: generating one at the reader's spot, the saved list, and the sheet's three states. `open` is the
 * sheet shown; a current summary that is not open is minimized to the floating button; dismissing clears it (the saved copy stays).
 */
export function useSummaries({ service, guideKey, guideTitle, doc, settings, here }: { service: ContentService; guideKey: string; guideTitle: string; doc: ViewDoc; settings: Settings; here: { current: Position } }) {
  const [saved, setSaved] = useState<SavedSummary[]>([]);
  const [current, setCurrent] = useState<CurrentSummary | null>(null);
  const [open, setOpen] = useState(false);
  const [fromFab, setFromFab] = useState(false);
  const job = useRef(0);
  const refresh = useCallback(() => service.summaries(guideKey).then(setSaved), [service, guideKey]);
  useEffect(() => { refresh(); }, [refresh]);

  const generate = async (pos: Position, id?: string) => {
    const section = sectionAt(doc, pos, settings.aiMaxChars)!;
    const title = section.title || guideTitle;
    const mine = ++job.current;
    setCurrent({ id, title, pos, status: 'working', linked: [], trimmed: section.trimmed });
    setOpen(true);
    setFromFab(false);
    try {
      const messages = summaryMessages(settings.aiSummaryPrompt ?? DEFAULT_SUMMARY_PROMPT, guideTitle, section);
      const reply = (await ask(aiConfig(settings), messages, section.trimmed, SUMMARY_FORMAT)).trim();
      if (mine !== job.current) return;
      const parsed = parseSummary(reply);
      const record: SavedSummary = { id: id ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, title, reply, linked: parsed ? linkableItems(parsed, section.text) : [], pos, createdAt: Date.now() };
      await service.saveSummary(guideKey, record);
      refresh();
      setCurrent({ id: record.id, title, pos, status: 'done', reply, linked: record.linked, trimmed: section.trimmed });
    } catch (e) {
      if (mine === job.current) setCurrent((c) => c && { ...c, status: 'failed', error: (e as Error).message });
    }
  };

  return {
    saved, current, open, fromFab,
    start: () => generate(here.current),
    regenerate: () => current && generate(current.pos, current.id),
    show: (s: SavedSummary) => { job.current++; setCurrent({ id: s.id, title: s.title, pos: s.pos, status: 'done', reply: s.reply, linked: s.linked, trimmed: false }); setOpen(true); setFromFab(false); },
    reopen: () => { setOpen(true); setFromFab(true); },
    minimize: () => setOpen(false),
    dismiss: () => { job.current++; setOpen(false); setCurrent(null); },
    remove: async (id: string) => {
      await service.removeSummary(guideKey, id);
      refresh();
      if (current?.id === id) { job.current++; setOpen(false); setCurrent(null); }
    },
  };
}

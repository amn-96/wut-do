import { ANSWER_FORMAT, type ContentService, type GuideChunk, type GuideEmbedding, type SavedPassage, type SavedSearch, type ViewDoc, answerMessages, chunkGuide, documentInputs, inputsHash, packVectors, parseAnswer, passageOf, questionInput, rankChunks } from '@wutdo/core';
import { useEffect, useRef, useState } from 'react';
import { ask, embedTexts } from './ai';
import type { Settings } from './settings';
import { newId } from './summaries';

export interface GuideSearchState {
  status: 'idle' | 'embedding' | 'searching' | 'answering' | 'failed';
  /** Share of the guide embedded so far, 0-1. */
  progress: number;
  question: string;
  /** The ones the answer cites come first once it is there. */
  passages: SavedPassage[];
  answer?: string;
  error?: string;
}

const IDLE: GuideSearchState = { status: 'idle', progress: 0, question: '', passages: [] };

/**
 * Search by meaning in the open guide. Its vectors are made on the first search (or by `embedGuide`) and again when the guide or the
 * model changed. Answers are saved with the guide; `onChange` hears when the saved ones change. `current` is whether there is
 * anything to come back to: hiding the sheet then minimizes it to its floating button and work goes on; dismissing clears it.
 */
export function useGuideSearch({ service, guideKey, guideTitle, doc, settings: { ai }, onChange }: { service: ContentService; guideKey: string; guideTitle: string; doc: ViewDoc; settings: Settings; onChange: () => void }) {
  const [state, setState] = useState(IDLE);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [fromFab, setFromFab] = useState(false);
  const [embedding, setEmbedding] = useState<GuideEmbedding>();
  const chunks = useRef<GuideChunk[]>(undefined);
  const job = useRef(0);
  const model = ai.embeddingModel;
  useEffect(() => { void service.embeddings?.get(guideKey).then(setEmbedding); }, [service, guideKey]);
  useEffect(() => () => { job.current++; }, []);

  /** Runs `work` as the only job; a newer one (or closing the guide) silences it. */
  const run = async (question: string, work: (update: (patch: Partial<GuideSearchState>) => boolean) => Promise<void>) => {
    const mine = ++job.current;
    const update = (patch: Partial<GuideSearchState>) => {
      if (mine !== job.current) return false;
      setState((s) => ({ ...s, ...patch }));
      return true;
    };
    setState({ ...IDLE, question });
    setDraft(question);
    try { await work(update); } catch (e) { update({ status: 'failed', error: (e as Error).message }); }
  };

  /** The guide's vectors, made now if there are none that fit; undefined when the job was dropped meanwhile. */
  const vectorsFor = async (parts: GuideChunk[], update: (patch: Partial<GuideSearchState>) => boolean, again = false) => {
    const inputs = documentInputs(model!, parts);
    const hash = inputsHash(inputs);
    if (!again && embedding?.model === model && embedding?.hash === hash) return embedding!.vectors;
    const embedded = await embedTexts(ai, inputs, (done) => update({ status: 'embedding', progress: done / inputs.length }));
    if (embedded.length < inputs.length) return undefined;
    const made = { key: guideKey, model: model!, hash, vectors: packVectors(embedded) };
    await service.embeddings?.put(made);
    setEmbedding(made);
    return made.vectors;
  };

  const clear = () => { job.current++; setState(IDLE); setDraft(''); };
  const dismiss = () => { clear(); setOpen(false); };
  const show = () => { if (!model) clear(); setFromFab(false); setOpen(true); };

  return {
    state, draft, setDraft, open, fromFab, embedded: !!embedding, available: !!model,
    current: state.status !== 'idle' || !!state.answer || !!draft.trim(),
    working: ['embedding', 'searching', 'answering'].includes(state.status),
    show, dismiss,
    reopen: () => { setFromFab(true); setOpen(true); },
    showSaved: ({ question, answer, passages }: SavedSearch) => { job.current++; setState({ ...IDLE, question, answer, passages }); setDraft(question); setFromFab(false); setOpen(true); },
    minimize: () => setOpen(false),
    remove: async (saved: SavedSearch) => {
      await service.removeSearch(guideKey, saved.id);
      onChange();
      if (state.question === saved.question && state.answer === saved.answer) dismiss();
    },
    embedGuide: () => {
      show();
      if (!model) return;
      void run('', async (update) => {
        await vectorsFor((chunks.current ??= chunkGuide(doc)), update, true);
        update({ status: 'idle' });
      });
    },
    search: (question: string) => run(question, async (update) => {
      const parts = (chunks.current ??= chunkGuide(doc));
      const vectors = await vectorsFor(parts, update);
      if (!vectors || !update({ status: 'searching' })) return;
      const questionVector = packVectors(await embedTexts(ai, [questionInput(model!, question)]));
      const found = (await rankChunks(parts, vectors, question, questionVector)).map((i) => parts[i]!);
      const passages = found.map((chunk, i) => passageOf(doc, chunk, question, i + 1));
      if (!update({ status: 'answering', passages })) return;
      const reply = await ask(ai, answerMessages(guideTitle, question, found), false, ANSWER_FORMAT);
      const { answer, sources } = parseAnswer(reply.trim(), found.length);
      const marked = passages.map((passage, i) => ({ ...passage, used: sources.includes(i) })).sort((a, b) => Number(b.used) - Number(a.used));
      // Saved even if the reader has moved on: a slow model's answer took minutes to get.
      await service.saveSearch(guideKey, { id: newId(), question, answer, passages: marked, createdAt: Date.now() });
      onChange();
      update({ status: 'idle', answer, passages: marked });
    }),
  };
}

import { ANSWER_FORMAT, type ContentService, type EmbeddingStore, type GuideChunk, type SavedPassage, type SavedSearch, UnreachableError, type ViewDoc, answerMessages, chunkGuide, documentInputs, inputsHash, installedBackends, packVectors, parseAnswer, passageOf, questionInput, rankChunks, setupNeeded } from '@wutdo/core';
import { useEffect, useRef, useState } from 'react';
import { ask, embedTexts } from './ai';
import { type Embedder, onDevice, useDeviceAi, withLocalEmbedder } from './localAi';
import { type Settings, aiConfigured } from './settings';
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
 * model changed, by the server or the on-device model, each with a store of its own. Without a chat model it stops at the passages. Answers are saved with the guide; `onChange` hears when the saved ones change. `current` is whether there is
 * anything to come back to: hiding the sheet then minimizes it to its floating button and work goes on; dismissing clears it.
 */
export function useGuideSearch({ service, guideKey, guideTitle, doc, settings, onChange }: { service: ContentService; guideKey: string; guideTitle: string; doc: ViewDoc; settings: Settings; onChange: () => void }) {
  const [state, setState] = useState(IDLE);
  const [draft, setDraft] = useState('');
  const [open, setOpen] = useState(false);
  const [fromFab, setFromFab] = useState(false);
  const [embedded, setEmbedded] = useState(false);
  const chunks = useRef<GuideChunk[]>(undefined);
  const job = useRef(0);
  const { ai, localAi } = settings;
  const device = useDeviceAi();
  const installed = !!device && installedBackends(device).length > 0;
  const preferDevice = onDevice && localAi.search === 'device';
  const notSetUp = device && setupNeeded(device);
  const server = !!(ai.baseUrl && ai.embeddingModel);
  const available = preferDevice || server || installed;
  const preferred = preferDevice ? service.localEmbeddings : service.embeddings;
  useEffect(() => { void preferred?.get(guideKey).then((kept) => setEmbedded(!!kept)); }, [preferred, guideKey]);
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

  /** Runs `work` with the preferred model and its store; a server that cannot be reached hands over to an installed on-device model. */
  const withEmbedder = async <T,>(work: (embedder: Embedder, store: EmbeddingStore) => Promise<T>): Promise<T> => {
    if (!preferDevice && server) {
      try {
        return await work({ model: ai.embeddingModel!, embed: (inputs, onBatch) => embedTexts(ai, inputs, onBatch) }, service.embeddings!);
      } catch (e) {
        if (!(e instanceof UnreachableError)) throw e;
        if (!installed) throw notSetUp ? new Error(`${e.message} ${notSetUp}`) : e;
      }
    }
    return withLocalEmbedder(localAi.backend, (embedder) => work(embedder, service.localEmbeddings!));
  };

  /** The guide's vectors, made now if there are none that fit; undefined when the job was dropped meanwhile. */
  const vectorsFor = async (embedder: Embedder, store: EmbeddingStore, parts: GuideChunk[], update: (patch: Partial<GuideSearchState>) => boolean, again = false) => {
    const { model } = embedder;
    const inputs = documentInputs(model, parts);
    const hash = inputsHash(inputs);
    const kept = await store.get(guideKey);
    if (!again && kept?.model === model && kept.hash === hash) return kept.vectors;
    const made = await embedder.embed(inputs, (done) => update({ status: 'embedding', progress: done / inputs.length }));
    if (made.length < inputs.length) return undefined;
    const vectors = packVectors(made);
    await store.put({ key: guideKey, model, hash, vectors });
    if (store === preferred) setEmbedded(true);
    return vectors;
  };

  const clear = () => { job.current++; setState(IDLE); setDraft(''); };
  const dismiss = () => { clear(); setOpen(false); };
  const show = () => { if (!available) clear(); setFromFab(false); setOpen(true); };

  return {
    state, draft, setDraft, open, fromFab, embedded, installed, available, notSetUp,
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
      if (!available) return;
      void run('', async (update) => {
        await withEmbedder((embedder, store) => vectorsFor(embedder, store, (chunks.current ??= chunkGuide(doc)), update, true));
        update({ status: 'idle' });
      });
    },
    search: (question: string) => run(question, async (update) => {
      const parts = (chunks.current ??= chunkGuide(doc));
      const found = await withEmbedder(async (embedder, store) => {
        const vectors = await vectorsFor(embedder, store, parts, update);
        if (!vectors || !update({ status: 'searching' })) return undefined;
        const questionVector = packVectors(await embedder.embed([questionInput(embedder.model, question)]));
        return (await rankChunks(parts, vectors, question, questionVector)).map((i) => parts[i]!);
      });
      if (!found) return;
      const passages = found.map((chunk, i) => passageOf(doc, chunk, question, i + 1));
      const answering = aiConfigured(settings);
      if (!update({ status: answering ? 'answering' : 'idle', passages }) || !answering) return;
      let reply: string;
      try {
        reply = await ask(ai, answerMessages(guideTitle, question, found), false, ANSWER_FORMAT);
      } catch (e) {
        if (!(e instanceof UnreachableError)) throw e;
        update({ status: 'idle' });
        return;
      }
      const { answer, sources } = parseAnswer(reply.trim(), found.length);
      const marked = passages.map((passage, i) => ({ ...passage, used: sources.includes(i) })).sort((a, b) => Number(b.used) - Number(a.used));
      // Saved even if the reader has moved on: a slow model's answer took minutes to get.
      await service.saveSearch(guideKey, { id: newId(), question, answer, passages: marked, createdAt: Date.now() });
      onChange();
      update({ status: 'idle', answer, passages: marked });
    }),
  };
}

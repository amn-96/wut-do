import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ContentService, type GuideEmbedding, MemoryGuideStore, answerMessages, chunkFocus, chunkGuide, chunkQuote, citationParts, documentInputs, UnreachableError, embed, inputsHash, packVectors, parseAnswer, rankChunks, toViewDoc } from '../src';

const CORPUS = new URL('./fixtures/corpus/', import.meta.url);
const pages = toViewDoc({ kind: 'pages', pages: [
  { title: 'Kokiri Forest', url: 'a', group: 'Walkthrough', html: '<p>Take the sword.</p>' },
  { title: 'Forest Temple', url: 'b', group: 'Walkthrough', html: `<p>Climb the <b>vines</b> to the bow room.</p><p>Shoot the frozen eye switch &amp; leave.</p>${'<p>Fight on through the hall.</p>'.repeat(80)}` },
] });

describe.skipIf(!existsSync(CORPUS))('chunkGuide on real text guides', () => {
  it.each(existsSync(CORPUS) ? readdirSync(CORPUS).filter((file) => file.endsWith('.txt')) : [])('%s: keeps every word, in order, at the right line', (file) => {
    const doc = toViewDoc({ kind: 'txt', text: readFileSync(new URL(file, CORPUS), 'utf8') });
    if (doc.kind !== 'text') throw new Error('not text');
    const chunks = chunkGuide(doc);
    const words = (text: string) => text.match(/[\p{L}\p{N}]+/gu)!.join('');
    expect(words(chunks.map((chunk) => chunk.text).join('\n'))).toBe(words(doc.raw));
    for (const { text, pos } of chunks) {
      expect(text.length).toBeLessThanOrEqual(1400);
      expect(doc.lines[pos.line!]).toContain(text.trimStart().split('\n')[0]!.trimEnd());
    }
  });
});

describe('chunkGuide', () => {
  it('names a chunk by its contents entries and never crosses into the next one', () => {
    const doc = { ...toViewDoc({ kind: 'txt', text: 'preface\nWALK\nintro\nCave\ngo left\nITEMS\nsword' }), toc: [{ title: 'Walk', level: 1 as const, line: 1 }, { title: 'Cave', level: 2 as const, line: 3 }, { title: 'Items', level: 1 as const, line: 5 }] };
    expect(chunkGuide(doc)).toEqual([
      { heading: '', text: 'preface', pos: { line: 0 } },
      { heading: 'Walk', text: 'WALK\nintro', pos: { line: 1 } },
      { heading: 'Walk > Cave', text: 'Cave\ngo left', pos: { line: 3 } },
      { heading: 'Items', text: 'ITEMS\nsword', pos: { line: 5 } },
    ]);
  });
  it('keeps number tables small enough for a 512-token model', () => {
    const table = Array.from({ length: 100 }, (_, i) => `${1000 + i} 2345 6789 0123 4567`).join('\n');
    const digits = chunkGuide(toViewDoc({ kind: 'txt', text: table })).map((chunk) => chunk.text.replace(/\D/g, '').length);
    expect(Math.max(...digits)).toBeLessThanOrEqual(420);
  });
  it('splits pages and finds words to land on that the page holds in one piece', () => {
    const chunks = chunkGuide(pages);
    expect(chunks[0]).toEqual({ heading: 'Walkthrough > Kokiri Forest', text: 'Take the sword.', pos: { page: 0, frac: 0 } });
    expect(chunks.length).toBeGreaterThan(2);
    expect(chunkQuote(pages, chunks[1]!, 'where is the bow room')).toBe('to the bow room.');
    expect(chunkQuote(pages, chunks[1]!, 'frozen eye')).toBe('Fight on through the hall.'); // its own line has an entity, so any quote on the chunk will do
    expect(chunkFocus(chunks[1]!, 'where is the frozen eye').split('\n')[0]).toBe('Shoot the frozen eye switch & leave.');
  });
  it('has nothing for image guides', () => expect(chunkGuide(toViewDoc({ kind: 'image', images: [] }))).toEqual([]));
});

describe('rankChunks', () => {
  const chunks = ['The door is down the hall', 'Buy the Hookshot in Kakariko', 'Fish in the pond'].map((text, line) => ({ heading: '', text, pos: { line } }));
  const vectors = packVectors([[1, 0, 0], [0, 1, 0], [0, 0, 2]]);
  it('puts what both rankings like first', async () => {
    expect((await rankChunks(chunks, vectors, 'where do I get the hookshot', packVectors([[0.5, 0.6, 0]])))[0]).toBe(1);
  });
  it('goes by meaning alone when the question is all filler words', async () => {
    expect(await rankChunks(chunks, vectors, 'what do I do', packVectors([[0, 0.1, 1]]))).toEqual([2, 1, 0]);
  });
});

describe('embedding a guide', () => {
  it('returns vectors in input order, and explains a model that makes none', async () => {
    const reply = (body: unknown) => (async () => new Response(JSON.stringify(body))) as typeof fetch;
    const cfg = { baseUrl: 'http://ai/v1', model: 'm' };
    expect(await embed(cfg, ['a', 'b'], reply({ data: [{ index: 1, embedding: [2] }, { index: 0, embedding: [1] }] }))).toEqual([[1], [2]]);
    await expect(embed(cfg, ['a'], reply({ choices: [] }))).rejects.toThrow('embedding model');
  });
  it('reads as stale when the text or the model\'s prompt changes', () => {
    const chunk = { heading: 'H', text: 'one', pos: {} };
    const hashes = [documentInputs('embeddinggemma', [chunk]), documentInputs('qwen3-embedding', [chunk]), documentInputs('embeddinggemma', [{ ...chunk, text: 'two' }])].map(inputsHash);
    expect(new Set(hashes).size).toBe(3);
  });
  it('tells an unreachable server from one that answers with an error', async () => {
    const cfg = { baseUrl: 'http://ai/v1', model: 'm' };
    const failure = (fetchImpl: typeof fetch) => embed(cfg, ['a'], fetchImpl).catch((e: unknown) => e instanceof UnreachableError);
    expect(await failure(async () => { throw new TypeError('fetch failed'); })).toBe(true);
    expect(await failure(async () => new Response('', { status: 502 }))).toBe(true);
    expect(await failure(async () => new Response('', { status: 400 }))).toBe(false);
  });
  it('is deleted with the guide', async () => {
    const kept = new Map<string, GuideEmbedding>([['gamefaqs:1', { key: 'gamefaqs:1', model: 'm', hash: 'h', vectors: new Float32Array(1) }]]);
    const service = new ContentService([], new MemoryGuideStore(), { embeddings: { get: async (key) => kept.get(key), put: async (made) => { kept.set(made.key, made); }, remove: async (key) => { kept.delete(key); } } });
    await service.removeSaved('gamefaqs:1');
    expect(kept.size).toBe(0);
  });
});

describe('answers', () => {
  it('numbers the passages from 1 and reads citations back as indices', () => {
    const [, user] = answerMessages('Zelda', 'where?', [{ heading: 'Cave', text: 'left', pos: {} }, { heading: '', text: 'right', pos: {} }]);
    expect(user!.content).toContain('[1] Cave\nleft\n\n[2]\nright');
    expect(parseAnswer('{"answer":"Right.","sources":[2,2,9]}', 2)).toEqual({ answer: 'Right.', sources: [1] });
    expect(parseAnswer('Go right.', 2)).toEqual({ answer: 'Go right.', sources: [] });
  });

  it('finds the citations in an answer, and counts them as sources', () => {
    expect(citationParts('Take the key [2], then the door [3, 1].')).toEqual(['Take the key ', [2], ', then the door ', [3, 1], '.']);
    expect(citationParts('Press [A] twice.')).toEqual(['Press [A] twice.']);
    expect(parseAnswer('{"answer":"Left [1], right [2][9].","sources":[2]}', 2).sources).toEqual([1, 0]);
    expect(parseAnswer('Go right [2].', 2).sources).toEqual([1]);
  });
});

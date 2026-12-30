import { create, insertMultiple, search } from '@orama/orama';
import type { ChatMessage } from '../ai';
import type { ReadingPosition, SavedPassage } from './game';
import { htmlToText } from './htmlText';
import type { ViewDoc } from './view';

/** A passage of a guide, small enough to search by meaning. `heading` is its path in the guide ("Walkthrough > Forest Temple"). */
export interface GuideChunk { heading: string; text: string; pos: ReadingPosition }

/**
 * A guide's vectors, one per `chunkGuide` chunk, back to back and of unit length. Chunks are cut again from the guide when it opens;
 * `hash` covers what was embedded, so a changed guide, changed chunking or another model all read as stale.
 */
export interface GuideEmbedding { key: string; model: string; hash: string; vectors: Float32Array }

export interface EmbeddingStore {
  get(key: string): Promise<GuideEmbedding | undefined>;
  put(embedding: GuideEmbedding): Promise<void>;
  remove(key: string): Promise<void>;
}

/** llama.cpp refuses inputs over 512 tokens unless told otherwise; the rest is room for the heading and the model's prompt. */
const MAX_TOKENS = 420;
const MAX_CHARS = 1400;

/** Digits and symbols take a token each, so a stat table costs three times what prose of the same length does. */
const tokenCost = (char: string) => (/[a-z]/i.test(char) ? 0.3 : /\s/.test(char) ? 0.1 : 1);

/** `text` cut at blank lines, else line ends, else sentences or words, into pieces within both limits, with their offsets. */
function split(text: string): Array<{ text: string; at: number }> {
  const pieces: Array<{ text: string; at: number }> = [];
  for (let at = 0; at < text.length;) {
    let length = 0;
    for (let tokens = 0; length < MAX_CHARS && at + length < text.length; length++) {
      tokens += tokenCost(text[at + length]!);
      if (tokens > MAX_TOKENS) break;
    }
    if (at + length < text.length) {
      const window = text.slice(at, at + length);
      // A blank line early in the window would leave a sliver.
      length = ['\n\n', '\n', '. ', ' '].map((mark) => window.lastIndexOf(mark) + mark.length).find((end) => end > length / 3) ?? length;
    }
    const piece = text.slice(at, at + length);
    if (/[\p{L}\p{N}]/u.test(piece)) pieces.push({ text: piece, at });
    at += length;
  }
  return pieces;
}

const headingPath = (...parts: Array<string | undefined>) => parts.filter(Boolean).join(' > ');

/** The passages of a guide in reading order, never crossing a contents entry (text guides) or page. Image guides have none. */
export function chunkGuide(doc: ViewDoc): GuideChunk[] {
  if (doc.kind === 'image') return [];
  if (doc.kind !== 'text') {
    const pages = doc.kind === 'pages' ? doc.pages : [{ title: '', html: doc.html, group: undefined }];
    return pages.flatMap(({ title, html, group }, page) => {
      const text = htmlToText(html);
      return split(text).map((piece) => ({ heading: headingPath(group, title), text: piece.text.trim(), pos: { page, frac: piece.at / text.length } }));
    });
  }
  const located = doc.toc.flatMap(({ title, level, line }) => (line === null ? [] : [{ title, level, line }])).sort((a, b) => a.line - b.line);
  let parent = '';
  const sections = [{ heading: '', line: 0 }, ...located.map(({ title, level, line }) => {
    if (level === 1) parent = title;
    return { heading: level === 1 ? title : headingPath(parent, title), line };
  })];
  return sections.flatMap(({ heading, line: from }, i) => {
    const text = doc.lines.slice(from, sections[i + 1]?.line).join('\n');
    return split(text).map((piece) => {
      const start = piece.at + piece.text.search(/\S/);
      return { heading, text: piece.text.replace(/^\s*\n/, '').trimEnd(), pos: { line: from + text.slice(0, start).split('\n').length - 1 } };
    });
  });
}

/** Orama matches word beginnings, so "do" in a question also finds "door" and "down". */
const FILLER = new Set('a an and are as at be but by can could did do does for from get got had has have how i if in into is it its me my much of on or should so some someone than that the their them then there these they this to was what when where which who why will with would you your'.split(' '));
const keywords = (question: string) => question.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter((word) => word && !FILLER.has(word));

/** The chunk from its line with the most words of the question on. */
export function chunkFocus(chunk: GuideChunk, question: string): string {
  const words = keywords(question);
  const lines = chunk.text.split('\n');
  const scores = lines.map((line) => words.filter((word) => line.toLowerCase().includes(word)).length);
  return lines.slice(scores.indexOf(Math.max(...scores))).join('\n');
}

/** A line `htmlToText` made from a table row. */
const TABLE_ROW = /^[^:.]+: [^;]+; /;

/**
 * Words of a chunk's page that sit in one HTML text node, from the line that fits the question best, for find to land on: `pos.frac`
 * is only a guess once images and tables are laid out. Undefined for text guides, whose line is exact.
 */
export function chunkQuote(doc: ViewDoc, chunk: GuideChunk, question: string): string | undefined {
  if (doc.kind !== 'pages' && doc.kind !== 'html') return undefined;
  const html = doc.kind === 'pages' ? doc.pages[chunk.pos.page!]!.html : doc.html;
  const nodes = html.split(/<[^>]+>|\n/).map((node) => node.trim().slice(0, 80).trim()).filter((node) => !node.includes('&'));
  const longestIn = (text: string) => nodes.filter((node) => text.includes(node)).reduce((longest, node) => (node.length > longest.length ? node : longest), '');
  const line = chunkFocus(chunk, question).split('\n')[0]!;
  if (!TABLE_ROW.test(line)) return longestIn(line) || longestIn(chunk.text) || undefined;
  // A table row's column labels and repeated values are found all over the page; its rarest value is the row itself.
  const values = line.replace(/(^|[;,] )[^;,:]+: /g, '$1');
  const count = (node: string) => nodes.filter((other) => other === node).length;
  const [rarest] = nodes.filter((node) => node.length > 3 && values.includes(node)).sort((a, b) => count(a) - count(b) || b.length - a.length);
  return rarest || longestIn(chunk.text) || undefined;
}

/** What is kept of a passage found for `question`: a snippet from the line that fits best, and how to get back to it. */
export const passageOf = (doc: ViewDoc, chunk: GuideChunk, question: string, n: number): SavedPassage => ({
  n,
  heading: chunk.heading,
  snippet: chunkFocus(chunk, question).replace(/[^\p{L}\p{N}\s]{3,}/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 160),
  pos: chunk.pos,
  quote: chunkQuote(doc, chunk, question),
  used: false,
});

/** How each embedding model wants documents and questions marked, by a word in its name. */
const PROMPTS: Array<{ model: RegExp; document: (heading: string, text: string) => string; question: (text: string) => string }> = [
  { model: /gemma/i, document: (heading, text) => `title: ${heading || 'none'} | text: ${text}`, question: (text) => `task: search result | query: ${text}` },
  { model: /qwen/i, document: (heading, text) => `${heading}\n${text}`, question: (text) => `Instruct: Given a question about a video game guide, retrieve passages that answer it\nQuery:${text}` },
  { model: /nomic/i, document: (heading, text) => `search_document: ${heading}\n${text}`, question: (text) => `search_query: ${text}` },
];
const PLAIN: Omit<(typeof PROMPTS)[number], 'model'> = { document: (heading, text) => `${heading}\n${text}`, question: (text) => text };
const promptFor = (model: string) => PROMPTS.find((prompt) => prompt.model.test(model)) ?? PLAIN;

/** Dividers, ASCII art and column gaps cost many tokens and mean nothing. */
const squeeze = (text: string) => text.replace(/([^\p{L}\p{N}\s])\1{3,}/gu, '$1$1$1').replace(/[ \t]{3,}/g, '  ');

export const documentInputs = (model: string, chunks: GuideChunk[]) => chunks.map(({ heading, text }) => promptFor(model).document(heading, squeeze(text)));
export const questionInput = (model: string, question: string) => promptFor(model).question(question);

/** cyrb53. `crypto.subtle` is missing on plain http pages, such as the dev server on the LAN. */
export function inputsHash(inputs: string[]): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const joined = inputs.join('\0');
  for (let i = 0; i < joined.length; i++) {
    const code = joined.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (2 ** 32 * (h2 & 0x1fffff) + (h1 >>> 0)).toString(36);
}

/** Vectors scaled to unit length and laid back to back. */
export function packVectors(vectors: number[][]): Float32Array {
  const dims = vectors[0]!.length;
  const packed = new Float32Array(vectors.length * dims);
  vectors.forEach((vector, i) => {
    const norm = Math.hypot(...vector);
    packed.set(vector.map((x) => x / norm), i * dims);
  });
  return packed;
}

const byScore = (scores: number[]) => scores.map((_, i) => i).sort((a, b) => scores[b]! - scores[a]!);
const RANK_DAMPING = 60;
const CANDIDATES = 30;

/** Chunk indices, best first, by meaning (cosine) and by keywords (BM25), merged by rank: names like "Hookshot" are lost on vectors alone. */
export async function rankChunks(chunks: GuideChunk[], vectors: Float32Array, question: string, questionVector: Float32Array, limit = 8): Promise<number[]> {
  const dims = questionVector.length;
  const cosine = byScore(chunks.map((_, i) => questionVector.reduce((sum, x, d) => sum + x * vectors[i * dims + d]!, 0)));
  const index = create({ schema: { heading: 'string', text: 'string' }, components: { tokenizer: { stemming: true, language: 'english' } } });
  await insertMultiple(index, chunks.map(({ heading, text }, i) => ({ id: String(i), heading, text })));
  const term = keywords(question).join(' ');
  // An empty term would match every passage.
  const keyword = term ? (await search(index, { term, limit: CANDIDATES })).hits.map((hit) => Number(hit.id)) : [];
  const merged = new Map<number, number>();
  for (const ranking of [cosine.slice(0, CANDIDATES), keyword]) ranking.forEach((i, rank) => merged.set(i, (merged.get(i) ?? 0) + 1 / (RANK_DAMPING + rank)));
  return [...merged].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([i]) => i);
}

export interface GuideAnswer { answer: string; sources: number[] }

export const ANSWER_FORMAT = {
  response_format: {
    type: 'json_schema',
    json_schema: {
      name: 'guide_answer',
      strict: true,
      schema: {
        type: 'object',
        properties: { answer: { type: 'string' }, sources: { type: 'array', items: { type: 'integer' } } },
        required: ['answer', 'sources'],
        additionalProperties: false,
      },
    },
  },
};

const ANSWER_PROMPT = 'The user is playing a video game and asks a question about it. Answer only from the numbered passages of the game guide below, in one to three short sentences, each followed by the number of its passage in brackets, like [2]. In "sources", list the numbers of the passages the answer comes from. If the passages do not answer the question, say so and leave "sources" empty.';

export function answerMessages(gameTitle: string, question: string, passages: GuideChunk[]): ChatMessage[] {
  const numbered = passages.map(({ heading, text }, i) => `[${i + 1}]${heading && ` ${heading}`}\n${text}`).join('\n\n');
  return [
    { role: 'system', content: ANSWER_PROMPT },
    { role: 'user', content: `Guide for ${gameTitle}.\n\n${numbered}\n\nQuestion: ${question}` },
  ];
}

/** The answer cut at its citations, "[2]" or "[2, 7]": text, and the passage numbers of each. */
export const citationParts = (answer: string): Array<string | number[]> => answer.split(/\[(\d+(?:\s*,\s*\d+)*)\]/).map((part, i) => (i % 2 ? part.split(',').map(Number) : part));

/** The reply with `sources` as indices into the passages sent, those cited in the text included. A reply that ignored the format is shown as it came. */
export function parseAnswer(reply: string, passageCount: number): GuideAnswer {
  let parsed: GuideAnswer = { answer: reply, sources: [] };
  try {
    const { answer, sources } = JSON.parse(reply) as GuideAnswer;
    if (typeof answer === 'string' && Array.isArray(sources)) parsed = { answer, sources };
  } catch { /* not JSON */ }
  const cited = citationParts(parsed.answer).flatMap((part) => (typeof part === 'string' ? [] : part));
  return { answer: parsed.answer, sources: [...new Set([...parsed.sources, ...cited])].map((n) => n - 1).filter((i) => i >= 0 && i < passageCount) };
}

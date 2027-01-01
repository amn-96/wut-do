import type { ChatMessage } from '../ai';
import type { ReadingPosition } from './game';
import { htmlToText } from './htmlText';
import type { ViewDoc } from './view';

/** The part of a guide the reader is in, as plain text, with a marker where the screen is. */
export interface GuideSection { title: string; text: string; trimmed: boolean }

export const READING_MARKER = '***THE USER IS HERE, BEGIN YOUR GUIDE FROM THIS POINT***';

export const DEFAULT_SUMMARY_PROMPT = `The user is playing a video game and wants to know how to get through the part of the guide below. The whole section is given for context, but the user has already done what comes before the line ${READING_MARKER}. Write the guide from that line onward: the actions they need to take, in order. Mention an earlier item only if they still need it. Keep everything brief: a key item is a name and where to get it, the summary is one or two sentences, and each step is a single short action. If the part is not a walkthrough (story, overview, discussion, reference), set walkthrough to false, leave key_items and steps empty, and make the summary a short paragraph on what the part says.`;

/** The reply shape a summary request asks the server to enforce (OpenAI `response_format`), so the reader can lay it out itself. */
export interface GuideSummary { walkthrough?: boolean; key_items: Array<{ item: string; location: string }>; summary: string; steps: string[] }

export const SUMMARY_FORMAT = {
  response_format: {
    type: 'json_schema',
    json_schema: {
      name: 'guide_summary',
      strict: true,
      schema: {
        type: 'object',
        properties: {
          walkthrough: { type: 'boolean' },
          key_items: { type: 'array', items: { type: 'object', properties: { item: { type: 'string' }, location: { type: 'string' } }, required: ['item', 'location'], additionalProperties: false } },
          summary: { type: 'string' },
          steps: { type: 'array', items: { type: 'string' } },
        },
        required: ['walkthrough', 'key_items', 'summary', 'steps'],
        additionalProperties: false,
      },
    },
  },
};

/** A small model can call an intro a walkthrough and still give no steps, so both count. Saved replies without the flag do too. */
export const isWalkthrough = ({ walkthrough, steps }: GuideSummary) => walkthrough !== false && steps.length > 0;

/** The reply as a summary, or undefined when the server ignored the format (the reader then shows the text as it came). */
export function parseSummary(reply: string): GuideSummary | undefined {
  try {
    const parsed = JSON.parse(reply) as Partial<GuideSummary>;
    return Array.isArray(parsed.key_items) && typeof parsed.summary === 'string' && Array.isArray(parsed.steps) ? (parsed as GuideSummary) : undefined;
  } catch { return undefined; }
}

/** `text` with the marker inserted at `focus` (a character offset). Past `max` characters, keeps the stretch around the marker. */
function withMarker(title: string, text: string, focus: number, max: number): GuideSection {
  const at = text.indexOf('\n', focus) < 0 ? text.length : text.indexOf('\n', focus);
  const marked = `${text.slice(0, at)}\n${READING_MARKER}${text.slice(at)}`;
  if (marked.length <= max) return { title, text: marked, trimmed: false };
  const from = Math.max(0, Math.min(at - Math.round(max * 0.4), marked.length - max));
  return { title, text: marked.slice(from, from + max), trimmed: true };
}

/** Lines `from` up to `to` as text, and the offset of `line` within it. */
function lineSpan(lines: string[], from: number, to: number, line: number) {
  const text = lines.slice(from, to).join('\n');
  return { text, focus: lines.slice(from, Math.max(from, line)).join('\n').length };
}

const WINDOW_LINES = 400; // a guide with no usable contents: this many lines either side

type TextDoc = Extract<ViewDoc, { kind: 'text' }>;

/** The lines of a text guide that make up the section containing `line`: its contents entry, else a window around it. */
function textSpan(doc: TextDoc, line: number) {
  const located = doc.toc.filter((e) => e.line !== null);
  const index = located.findLastIndex((e) => e.line! <= line);
  const entry = located[index];
  return {
    title: entry?.title ?? '',
    from: entry ? entry.line! : Math.max(0, line - WINDOW_LINES),
    to: entry ? (located[index + 1]?.line ?? doc.lines.length) : Math.min(doc.lines.length, line + WINDOW_LINES),
  };
}

/**
 * Where a summary's section is in the guide, for readers to confine a search to it: `lines` (text guides, `from` up to `to`) or `page`
 * (multi-page guides), and the reader's spot in it (`line`, `frac`). A single-page HTML guide has only the spot.
 */
export interface SectionScope { page?: number; lines?: [from: number, to: number]; line?: number; frac?: number }

export function scopeOf(doc: ViewDoc, pos: ReadingPosition): SectionScope {
  if (doc.kind === 'pages') return { page: pos.page ?? 0, frac: pos.frac };
  if (doc.kind === 'text') { const { from, to } = textSpan(doc, pos.line ?? 0); return { lines: [from, to], line: pos.line ?? 0 }; }
  return { frac: pos.frac };
}

/**
 * What to hand a model for "how do I get through this part": the contents entry (text guides) or page (multi-page guides) the
 * reader is in, whole, or the stretch of it around the reader when it will not fit in `maxChars`. Guides with neither contents
 * nor pages (single-page HTML, uncatalogued text) use the stretch around the reader. Image guides have no text: null.
 */
export function sectionAt(doc: ViewDoc, pos: ReadingPosition, maxChars: number): GuideSection | null {
  if (doc.kind === 'image') return null;
  if (doc.kind === 'pages') {
    const page = doc.pages[pos.page ?? 0]!;
    const text = htmlToText(page.html);
    return withMarker(page.title, text, Math.round((pos.frac ?? 0) * text.length), maxChars);
  }
  if (doc.kind === 'html') {
    const text = htmlToText(doc.html);
    return withMarker('', text, Math.round((pos.frac ?? 0) * text.length), maxChars);
  }
  const line = pos.line ?? 0;
  const { title: entryTitle, from, to } = textSpan(doc, line);
  const { text, focus } = lineSpan(doc.lines, from, to, line);
  return withMarker(entryTitle, text, focus, maxChars);
}

/** The chat for a summary: the instruction as the system message, the section as the user's. */
export function summaryMessages(prompt: string, gameTitle: string, section: GuideSection): ChatMessage[] {
  const where = section.title ? `, section "${section.title}"` : '';
  const note = `The line ${READING_MARKER} shows where the user currently is.${section.trimmed ? ' The section was too long, so only the stretch around that line is included.' : ''}`;
  return [
    { role: 'system', content: prompt },
    { role: 'user', content: `Guide for ${gameTitle}${where}. ${note}\n\n${section.text}` },
  ];
}

/** The key items of a summary that occur, ignoring case, in the section it was made from: the ones a reader can find in the guide. */
export function linkableItems(summary: GuideSummary, sectionText: string): string[] {
  const haystack = sectionText.toLowerCase();
  return summary.key_items.map((k) => k.item).filter((name) => name.trim() && haystack.includes(name.toLowerCase()));
}

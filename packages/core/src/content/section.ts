import type { ChatMessage } from '../ai';
import type { ReadingPosition } from './game';
import type { ViewDoc } from './view';

/** The part of a guide the reader is in, as plain text, with a marker where the screen is. */
export interface GuideSection { title: string; text: string; trimmed: boolean }

export const READING_MARKER = '>>> THE PLAYER IS READING HERE <<<';

export const DEFAULT_SUMMARY_PROMPT = 'The user wants to understand how to beat this part of the game. This is a detailed guide. Please distill it down to the actions needed to be taken to get through it and present it in a step by step order. Reply in plain text with numbered steps; no markdown.';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ' };

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|ul|ol|section)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name: string) => ENTITIES[name]!)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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
  const located = doc.toc.filter((e) => e.line !== null);
  const index = located.findLastIndex((e) => e.line! <= line);
  const entry = located[index];
  const from = entry ? entry.line! : Math.max(0, line - WINDOW_LINES);
  const to = entry ? (located[index + 1]?.line ?? doc.lines.length) : Math.min(doc.lines.length, line + WINDOW_LINES);
  const { text, focus } = lineSpan(doc.lines, from, to, line);
  return withMarker(entry?.title ?? '', text, focus, maxChars);
}

/** The chat for a summary: the instruction as the system message, the section as the user's. */
export function summaryMessages(prompt: string, gameTitle: string, section: GuideSection): ChatMessage[] {
  const where = section.title ? `, section "${section.title}"` : '';
  const note = `The line ${READING_MARKER} shows where the player currently is.${section.trimmed ? ' The section was too long, so only the stretch around that line is included.' : ''}`;
  return [
    { role: 'system', content: prompt },
    { role: 'user', content: `Guide for ${gameTitle}${where}. ${note}\n\n${section.text}` },
  ];
}

import type { GuideContent, GuideImage, GuidePage, SavedAsset } from '../types';
import { type Block, splitBlocks } from '../text/reflow';
import { type TocEntry, declaredToc } from '../text/toc';
import { decodeAttr } from './assets';

/**
 * What a frontend renders. Every provider's GuideContent ends up as one of these, so a UI never needs to know which site a
 * guide came from. Site-specific cleanup belongs in the provider folder, before it returns GuideContent.
 */
export type ViewDoc = (
  /** `lines` is the text exactly as authored; `blocks` is the optional reflowed reading of it; `toc` is the author's own contents list. */
  | { kind: 'text'; raw: string; lines: string[]; blocks: Block[]; toc: TocEntry[] }
  | { kind: 'html'; html: string; baseUrl: string }
  | { kind: 'pages'; pages: GuidePage[] }
  | { kind: 'image'; images: GuideImage[] }
) & {
  /** Saved images by original URL. A reader swaps these in for the remote URLs (see `localizeImages`). */
  assets?: Record<string, SavedAsset>;
  /** The provider's stylesheet, applied by the reader's frame at display time so saved guides pick up CSS fixes. */
  css?: string;
  /**
   * CSS selector of the elements a guide uses for an item's own mention, set by a provider that marks it (Zelda Dungeon hyperlinks
   * an item where it is picked up, but also in its summary box). A reader sends a summary's item links to the first such mention
   * in the section, instead of the last mention.
   */
  itemMention?: string;
};

export function toViewDoc(c: GuideContent): ViewDoc {
  if (c.kind === 'pokedex') throw new Error('The Pokédex has its own screen.');
  const assets = c.assets;
  if (c.kind === 'txt') {
    const raw = c.text.replace(/\r\n?/g, '\n');
    return { kind: 'text', raw, lines: raw.split('\n'), blocks: splitBlocks(raw), toc: declaredToc(raw) };
  }
  if (c.kind === 'pages') return { kind: 'pages', pages: c.pages, assets };
  if (c.kind === 'image') return { kind: 'image', images: c.images, assets };
  return { kind: 'html', html: c.html, baseUrl: c.baseUrl, assets };
}

/** Point `<img src>` at local copies. `local` maps an original URL to a platform URL (blob:, file:, capacitor:); unknown URLs stay remote. */
export function localizeImages(html: string, local: (url: string) => string | undefined): string {
  return html.replace(/(<img\b[^>]*?\ssrc=")([^"]+)(")/gi, (m, a: string, src: string, b: string) => {
    const to = local(decodeAttr(src));
    return to ? a + to + b : m;
  });
}

export const pageAnchor = (i: number) => `gs-page-${i}`;

/** What a section holds: the page's title heading, then its HTML. */
export const pageBody = (p: GuidePage) => `<h1 class="gs-page-title">${escapeHtml(p.title)}</h1>${p.html}`;

/** Rendered height per character of page HTML, until a reader measures its own. */
const PX_PER_CHAR = 0.4;

/**
 * All pages as one document for continuous scrolling. Each page is a `<section id=pageAnchor(i)>` headed by its title. Pages not in
 * `live` are empty `gs-pending` placeholders with an estimated height, for a reader to fill in later; omit `live` to include every page.
 */
export function joinPages(pages: GuidePage[], live?: ReadonlySet<number>): string {
  return pages.map((p, i) => {
    const body = pageBody(p);
    return !live || live.has(i)
      ? `<section id="${pageAnchor(i)}" class="gs-page">${body}</section>`
      : `<section id="${pageAnchor(i)}" class="gs-page gs-pending" style="height:${Math.round(body.length * PX_PER_CHAR)}px"></section>`;
  }).join('\n');
}

/** The unfilled page nearest `at` (the next one on a tie, since readers move forward), or -1 when all are filled. */
export function nextToFill(filled: readonly boolean[], at: number): number {
  for (let d = 0; d < filled.length; d++) {
    if (filled[at + d] === false) return at + d;
    if (filled[at - d] === false) return at - d;
  }
  return -1;
}

/** Index of the page a link points at (ignoring #fragment), or -1. Lets a reader keep in-guide links inside the guide. */
export function findPage(pages: GuidePage[], href: string): number {
  const strip = (u: string) => u.split('#')[0]!.replace(/\/$/, '');
  const target = strip(href);
  return pages.findIndex((p) => strip(p.url) === target);
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

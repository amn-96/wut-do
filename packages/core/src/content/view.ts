import type { GuideContent, GuidePage } from '../types';
import { type Block, splitBlocks } from '../text/reflow';
import { type TocEntry, declaredToc } from '../text/toc';

/**
 * What a frontend renders. Every provider's GuideContent ends up as one of these, so a UI never needs to know which site a
 * guide came from. Site-specific cleanup belongs in the provider folder, before it returns GuideContent.
 */
export type ViewDoc =
  /** `lines` is the text exactly as authored; `blocks` is the optional reflowed reading of it; `toc` is the author's own contents list. */
  | { kind: 'text'; raw: string; lines: string[]; blocks: Block[]; toc: TocEntry[] }
  | { kind: 'html'; html: string; baseUrl: string }
  | { kind: 'pages'; pages: GuidePage[] };

export function toViewDoc(c: GuideContent): ViewDoc {
  if (c.kind === 'txt') {
    const raw = c.text.replace(/\r\n?/g, '\n');
    return { kind: 'text', raw, lines: raw.split('\n'), blocks: splitBlocks(raw), toc: declaredToc(raw) };
  }
  if (c.kind === 'pages') return { kind: 'pages', pages: c.pages };
  return { kind: 'html', html: c.html, baseUrl: c.baseUrl };
}

export const pageAnchor = (i: number) => `gs-page-${i}`;

/** All pages as one document for continuous scrolling. Each page is a `<section id=pageAnchor(i)>` headed by its title. */
export function joinPages(pages: GuidePage[]): string {
  return pages.map((p, i) => `<section id="${pageAnchor(i)}" class="gs-page"><h1 class="gs-page-title">${escapeHtml(p.title)}</h1>${p.html}</section>`).join('\n');
}

/** Index of the page a link points at (ignoring #fragment), or -1. Lets a reader keep in-guide links inside the guide. */
export function findPage(pages: GuidePage[], href: string): number {
  const strip = (u: string) => u.split('#')[0]!.replace(/\/$/, '');
  const target = strip(href);
  return pages.findIndex((p) => strip(p.url) === target);
}

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

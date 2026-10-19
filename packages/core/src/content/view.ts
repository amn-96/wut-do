import type { GuideContent } from '../types';
import { type Block, splitBlocks } from '../text/reflow';
import { type TocEntry, detectToc } from '../text/toc';

/**
 * What a frontend renders. Every provider's GuideContent ends up as one of these, so a UI never needs to know which site a
 * guide came from. Site-specific cleanup belongs in the provider folder, before it returns GuideContent.
 */
export type ViewDoc =
  | { kind: 'text'; blocks: Block[]; toc: TocEntry[]; raw: string }
  | { kind: 'html'; html: string; baseUrl: string };

export function toViewDoc(c: GuideContent): ViewDoc {
  if (c.kind === 'txt') return { kind: 'text', blocks: splitBlocks(c.text), toc: detectToc(c.text), raw: c.text };
  return { kind: 'html', html: c.html, baseUrl: c.baseUrl };
}

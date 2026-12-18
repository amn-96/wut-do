import type { ViewDoc } from '../../content/view';
import { resolveUrl } from '../../html';
import { type FetchGuideOptions, type Game, type GuideContent, type GuidePage, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { absolutizeUrls, fetchDoc, fetchPageOrSkip, fetchText, sleep } from '../shared';
import { PG_CSS } from './style';

const BASE = 'https://pixelguides.org';

/**
 * Selectors verified against real pages (test/fixtures/pixelguides, captured 2026-12-18). Static Astro site, no Cloudflare and no
 * content API. `/llms.txt` is the site's own index: `### <console>` headings, then one `- [Title](url): <Console> · <year>; ...`
 * line per game (chapters indented below it), so it is the game list.
 * - A game hub lists its chapters as `#sections a.chapter` and its reference pages (bosses, items, maps) as `#reference a.refcard`;
 *   its own prose is `.hub-prose`.
 * - Every chapter and reference page has its body in `article.content`, ending in a prev/next `.guide-nav` and a `.guide-links` list.
 */
export class PixelGuidesProvider implements GuideProvider {
  readonly id = 'pixelguides' as const;
  readonly name = 'Pixel Guides';
  private index?: Promise<Game[]>;
  /** `pageDelayMs`: pause between chapter requests. */
  constructor(private http: HttpClient, private opts: { pageDelayMs?: number } = {}) {}

  async searchGames(query: string): Promise<Game[]> {
    const words = normalize(query).split(' ').filter(Boolean);
    return (await this.games()).filter((g) => words.every((w) => normalize(g.title).includes(w)));
  }

  private games(): Promise<Game[]> {
    this.index ??= fetchText(this.http, this.id, `${BASE}/llms.txt`).then(parseGames, (e) => { this.index = undefined; throw e; });
    return this.index;
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    const doc = await fetchDoc(this.http, this.id, game.url);
    const base = { provider: this.id, gameId: game.id, format: 'html' as const, platform: game.platform };
    return [
      { ...base, id: game.id, title: `${game.title} Walkthrough`, section: 'Walkthrough', primary: true, url: game.url },
      ...links(doc, '#reference a.refcard').map(({ title, url }) => ({ ...base, id: new URL(url).pathname.replace(/^\/|\/$/g, ''), title, section: 'Reference', url })),
    ];
  }

  view(doc: ViewDoc): ViewDoc {
    return doc.kind === 'html' || doc.kind === 'pages' ? { ...doc, css: PG_CSS } : doc;
  }

  async fetchArtUrl(ref: GuideRef): Promise<string | undefined> {
    const doc = await fetchDoc(this.http, this.id, `${BASE}/${ref.gameId}/`);
    return doc.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? undefined;
  }

  async fetchGuide(ref: GuideRef, opts: FetchGuideOptions = {}): Promise<GuideContent> {
    const doc = await fetchDoc(this.http, this.id, ref.url);
    if (ref.id !== ref.gameId) return { kind: 'html', html: clean(doc, 'article.content', ref.url), baseUrl: ref.url };
    const chapters = links(doc, '#sections a.chapter');
    const pages: GuidePage[] = [{ title: 'Introduction', url: ref.url, html: clean(doc, '.hub-prose', ref.url) }];
    await opts.onPage?.(pages[0]!);
    for (const [i, chapter] of chapters.entries()) {
      await sleep(this.opts.pageDelayMs ?? 500);
      const page = await this.fetchPage(ref, chapter);
      pages.push(page);
      opts.onProgress?.(i + 1, chapters.length);
      await opts.onPage?.(page);
    }
    return { kind: 'pages', pages };
  }

  fetchPage(_ref: GuideRef, { title, url }: Pick<GuidePage, 'title' | 'url'>): Promise<GuidePage> {
    return fetchPageOrSkip(this.http, this.id, { title, url }, (doc) => ({ title, url, html: clean(doc, 'article.content', url) }));
  }
}

const normalize = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

const GAME_LINE = /^- \[(.+?)\]\((https:\/\/pixelguides\.org\/([^/]+)\/)\): ([^·]+?) · (\w+)/;

/** Exposed for tests: the games in `/llms.txt` (unindented `Console · year` entries; chapters are indented, other links carry no year). */
export function parseGames(llms: string): Game[] {
  return llms.split('\n').flatMap((line) => {
    const m = GAME_LINE.exec(line);
    return m ? [{ provider: 'pixelguides' as const, id: m[3]!, title: m[1]!, url: m[2]!, platform: m[4]!.trim(), year: m[5]! }] : [];
  });
}

/** The hub's cards: each card's `aria-label` (chapters) or `.rc-t` text (reference) is its title. */
function links(doc: Document, selector: string): Array<{ title: string; url: string }> {
  return Array.from(doc.querySelectorAll(selector), (a) => ({
    title: (a.getAttribute('aria-label') ?? a.querySelector('.rc-t')?.textContent ?? a.textContent ?? '').trim(),
    url: resolveUrl(a.getAttribute('href')!, BASE),
  }));
}

/**
 * The page body without site chrome: scripts, icons (inline svg), the chapter's own contents list and the prev/next and related
 * links go (the reader has its own contents); inline styles (only CSS variables for the site's lightbox) and handlers go;
 * screenshots are unwrapped from their full-size links (the same file); sort buttons in table headers become their label.
 */
function clean(doc: Document, selector: string, url: string): string {
  const body = doc.querySelector(selector);
  if (!body) throw new ProviderError('pixelguides', 'parse', `no ${selector} at ${url}`);
  body.querySelectorAll('script, style, svg, noscript, iframe, .source-toc, .guide-nav, .guide-links, .zoomlink').forEach((n) => n.remove());
  body.querySelectorAll('th button').forEach((b) => b.replaceWith(b.querySelector('span')?.textContent ?? ''));
  body.querySelectorAll('a.source-fullres').forEach((a) => a.replaceWith(...Array.from(a.childNodes)));
  body.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) if (/^(on|data-|style$|loading$|decoding$|fetchpriority$)/i.test(attr.name)) el.removeAttribute(attr.name);
  });
  absolutizeUrls(body, url);
  return body.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
}

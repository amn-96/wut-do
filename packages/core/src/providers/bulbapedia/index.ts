import type { ViewDoc } from '../../content/view';
import { resolveUrl } from '../../html';
import { type FetchGuideOptions, type Game, type GuideContent, type GuidePage, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { absolutizeUrls, fetchDoc, fetchPageOrSkip, fetchText, sharpen, sleep } from '../shared';
import { stripPaint } from '../stripPaint';
import { restyle } from './restyle';
import { BULBA_CSS } from './style';

const BASE = 'https://bulbapedia.bulbagarden.net';
const API = `${BASE}/w/api.php?format=json&formatversion=2`;
/** robots.txt Crawl-delay. */
const CRAWL_DELAY_MS = 5000;
const NAMESPACE = 'Walkthrough:';
const pageUrl = (title: string) => `${BASE}/wiki/${encodeURI(title.replace(/ /g, '_'))}`;

/** The species a link to a Bulbapedia Pokémon page is about, spelled as PokéAPI spells it ("Farfetch’d"). */
export function bulbapediaSpecies(href: string): string | undefined {
  const { origin, pathname } = new URL(href, BASE);
  if (origin !== BASE) return;
  return decodeURIComponent(pathname).match(/^\/wiki\/(.+)_\(Pokémon\)$/)?.[1]!.replace(/_/g, ' ').replace(/'/g, '’');
}

type Entry = Pick<GuidePage, 'title' | 'url' | 'group'>;

/**
 * Bulbapedia's walkthroughs (MediaWiki, namespace 108 `Walkthrough:`), checked against real API answers 2026-12-29
 * (test/fixtures/bulbapedia). Plain HTTP, no Cloudflare. Text is CC BY-NC-SA 2.5.
 * - A page without `/` is a game; `list=allpages` leaves redirects out, and the game list is the only search.
 * - A game's page links its chapters (`Walkthrough:<game>/Part 1`, DLC under its own name) from a contents table whose heading
 *   rows ("Main Storyline", "Post-Game") group them. Games without chapters are a single page.
 * - Pages come from `action=parse`: party and Pokémon cards are styled by `<style>` blocks and inline colours, both replaced by
 *   `BULBA_CSS`; `.PKMNnone` boxes are hidden placeholders. `restyle` then rebuilds trainer, item and encounter tables and
 *   party cards.
 */
export class BulbapediaProvider implements GuideProvider {
  readonly id = 'bulbapedia' as const;
  readonly name = 'Bulbapedia';
  private index?: Promise<Game[]>;
  /** Answers a wiki page URL with that page's parsed HTML, so the shared page helpers apply to the API. */
  private wiki: HttpClient = {
    get: async (url) => {
      const title = decodeURIComponent(new URL(url).pathname.slice('/wiki/'.length));
      const res = await this.http.get(`${API}&action=parse&prop=text&redirects=1&disableeditsection=1&disabletoc=1&disablelimitreport=1&page=${encodeURIComponent(title)}`);
      return res.status < 400 ? { ...res, text: JSON.parse(res.text).parse?.text ?? '' } : res;
    },
  };
  /** `pageDelayMs`: pause between requests. */
  constructor(private http: HttpClient, private opts: { pageDelayMs?: number } = {}) {}

  async searchGames(query: string): Promise<Game[]> {
    // RomM names a single version ("Pokemon Red Version").
    const words = normalize(query).split(' ').filter((word) => word && word !== 'version');
    const whole = (game: Game) => Number(words.every((word) => normalize(game.title).split(' ').includes(word)));
    return (await this.games())
      .filter((game) => words.every((word) => normalize(game.title).includes(word)))
      .sort((a, b) => whole(b) - whole(a) || a.title.length - b.title.length);
  }

  private games(): Promise<Game[]> {
    this.index ??= this.fetchGames().catch((e) => { this.index = undefined; throw e; });
    return this.index;
  }

  private async fetchGames(): Promise<Game[]> {
    const games: Game[] = [];
    let from: string | undefined;
    do {
      if (from) await sleep(this.opts.pageDelayMs ?? CRAWL_DELAY_MS);
      const url = `${API}&action=query&list=allpages&apnamespace=108&apfilterredir=nonredirects&aplimit=max${from ? `&apcontinue=${encodeURIComponent(from)}` : ''}`;
      const answer = JSON.parse(await fetchText(this.http, this.id, url));
      for (const { title } of answer.query.allpages as Array<{ title: string }>) {
        const name = title.slice(NAMESPACE.length);
        if (!name.includes('/')) games.push({ provider: this.id, id: name, title: name, url: pageUrl(title) });
      }
      from = answer.continue?.apcontinue;
    } while (from);
    return games;
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    return [{ provider: this.id, gameId: game.id, id: game.id, title: `${game.title} Walkthrough`, author: 'Bulbapedia editors (CC BY-NC-SA)', section: 'Walkthrough', primary: true, format: 'html', url: game.url }];
  }

  view(doc: ViewDoc): ViewDoc {
    return doc.kind === 'html' || doc.kind === 'pages' ? { ...doc, css: BULBA_CSS } : doc;
  }

  /** The box art heading the game page's infobox. */
  async fetchArtUrl(ref: GuideRef): Promise<string | undefined> {
    const doc = await fetchDoc(this.wiki, this.id, ref.url);
    return doc.querySelector('.infobox img')?.getAttribute('src') ?? undefined;
  }

  async fetchGuide(ref: GuideRef, opts: FetchGuideOptions = {}): Promise<GuideContent> {
    const root = await fetchDoc(this.wiki, this.id, ref.url);
    const chapters = parseContents(root);
    root.querySelectorAll('a[href^="/wiki/Walkthrough:"]').forEach((link) => { if (isChapter(link)) link.closest('table')?.remove(); });
    const intro = clean(root, ref.url, ref.gameId);
    if (!chapters.length) return { kind: 'html', html: intro, baseUrl: ref.url };
    const pages: GuidePage[] = [{ title: 'Introduction', url: ref.url, html: intro }];
    await opts.onPage?.(pages[0]!);
    for (const [i, chapter] of chapters.entries()) {
      await sleep(this.opts.pageDelayMs ?? CRAWL_DELAY_MS);
      const page = await this.fetchPage(ref, chapter);
      pages.push(page);
      opts.onProgress?.(i + 1, chapters.length);
      await opts.onPage?.(page);
    }
    return { kind: 'pages', pages };
  }

  fetchPage({ gameId }: GuideRef, { title, url, group }: Entry): Promise<GuidePage> {
    const stub = { title, url, ...(group && { group }) };
    return fetchPageOrSkip(this.wiki, this.id, stub, (doc) => ({ ...stub, html: clean(doc, url, gameId) }));
  }
}

const normalize = (s: string) => s.normalize('NFD').replace(/\p{M}|[’']/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

const isChapter = (link: Element) => link.getAttribute('href')!.split('#')[0]!.includes('/', '/wiki/'.length);

/** The chapters a game page links, in its order: "Part 3: Viridian Forest, ..." under the contents table's heading rows. Exposed for tests. */
export function parseContents(doc: Document): Entry[] {
  const chapters = new Map<string, Entry>();
  for (const link of Array.from(doc.querySelectorAll('a[href^="/wiki/Walkthrough:"]'))) {
    const url = resolveUrl(link.getAttribute('href')!, BASE).split('#')[0]!;
    if (!isChapter(link) || chapters.has(url)) continue;
    const row = link.closest('tr');
    // Version marks ("Academy<sup>S</sup>") would run into the word in a plain-text title.
    row?.querySelectorAll('sup').forEach((mark) => mark.before(' '));
    const about = link.parentElement?.tagName === 'TH' ? row?.querySelector('td:last-child')?.textContent?.trim() : '';
    const name = link.textContent!.trim();
    chapters.set(url, { title: about ? `${name}: ${about}` : name, url, group: row ? headingAbove(row) : undefined });
  }
  return [...chapters.values()];
}

function headingAbove(row: Element): string | undefined {
  for (let above = row.previousElementSibling; above; above = above.previousElementSibling) {
    const heading = above.querySelector('th[colspan]');
    if (heading && !above.querySelector('a, td')) {
      const text = heading.textContent!.trim();
      return text === 'Contents' ? undefined : text || undefined;
    }
  }
}

/**
 * The wiki's `srcset` stops at twice the shown size; it serves any thumbnail width, and the original at its own. Sprites and
 * icons (shown up to 64px) keep the `srcset` sizes.
 */
function offerLargeThumb(img: Element): void {
  const src = img.getAttribute('src')!;
  const fileWidth = Number(img.getAttribute('data-file-width'));
  if (!fileWidth || !src.includes('/thumb/') || Number(img.getAttribute('width')) <= 64) return;
  const width = Math.min(fileWidth, 1024);
  const url = width < fileWidth ? src.replace(/\/\d+px-(?=[^/]*$)/, `/${width}px-`) : src.replace('/thumb/', '/').replace(/\/[^/]*$/, '');
  img.setAttribute('srcset', `${url} ${width}w`);
}

/** The page body without wiki chrome: styles, the contents list, previous/next bars, the project banner and site colours go. */
function clean(doc: Document, url: string, game: string): string {
  const body = doc.querySelector('.mw-parser-output');
  if (!body) throw new ProviderError('bulbapedia', 'parse', `no walkthrough at ${url}`);
  body.querySelectorAll('style, script, link, .toc, .mw-editsection, .mw-collapsible-toggle-placeholder, .PKMNnone').forEach((n) => n.remove());
  body.querySelectorAll('.WTName').forEach((n) => n.closest('.roundy')?.remove());
  body.querySelectorAll('a[href="/wiki/Bulbapedia:Project_Walkthroughs"]').forEach((n) => n.closest('table')?.remove());
  body.querySelectorAll('.partybox [style*="display: none"]').forEach((n) => n.remove());
  // A version a Pokémon or item is not in is told apart only by a white background, which goes with the site's colours.
  body.querySelectorAll('th[style], td[style], span[style]').forEach((mark) => {
    // A white cell can still hold its mark on a coloured span.
    if (/background:\s*#fff\b/i.test(mark.getAttribute('style')!) && mark.querySelector('span[style*="color"]') && !mark.querySelector('[style*="background"]') && mark.textContent!.trim().length <= 3) mark.textContent = '';
  });
  body.querySelectorAll('tr').forEach((row) => { if (row.textContent!.trim().startsWith('A colored background means')) row.remove(); });
  // A card `restyle` leaves alone has labels, values and moves in separate blocks; `htmlToText` reads each of these as one line.
  body.querySelectorAll('.partytrainer, .PKMNright, .PKMNmovebox').forEach((n) => n.setAttribute('data-line', ''));
  stripPaint(body);
  // Bulbapedia draws the Pokémon Dollar by restyling "$" with its own font; the ruble sign is the closest glyph.
  body.querySelectorAll('.pdollar').forEach((sign) => { sign.textContent = '₽'; });
  // Spacer rows and unused move slots would show as empty boxes once the site's colours are gone.
  body.querySelectorAll('tr, .PKMNmovebox').forEach((n) => { if (!n.textContent!.trim() && !n.querySelector('img')) n.remove(); });
  body.querySelectorAll('a.mw-file-description').forEach((a) => a.replaceWith(...Array.from(a.childNodes)));
  body.querySelectorAll('img').forEach((img) => {
    offerLargeThumb(img);
    sharpen(img);
    img.removeAttribute('srcset');
  });
  body.querySelectorAll('img, [typeof]').forEach((el) => {
    for (const attr of Array.from(el.attributes)) if (/^(data-|typeof$|loading$|decoding$)/.test(attr.name)) el.removeAttribute(attr.name);
  });
  restyle(body, game);
  absolutizeUrls(body, url);
  return body.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
}

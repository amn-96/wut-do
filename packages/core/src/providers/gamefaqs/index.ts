import { parseHtml, resolveUrl } from '../../html';
import { type Game, type GuideContent, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { fetchDoc, fetchText } from '../shared';
import { rankGames, scoreGuide } from './rank';

const BASE = 'https://gamefaqs.gamespot.com';

/**
 * Selectors verified against real pages (test/fixtures/gamefaqs, captured 2026-10-01).
 * Fetching needs a real browser engine (Cloudflare): see docs/ARCHITECTURE.md. Search is a plain GET to /search_advanced?game=; it is
 * reliable once the host is warmed (server BrowserFetcher loads the homepage first, verified cold and warm 2026-10-19). A
 * degraded page is still detected and retried in searchGames, so no form-submit capability is needed.
 */
export class GameFaqsProvider implements GuideProvider {
  readonly id = 'gamefaqs' as const;
  readonly name = 'GameFAQs';
  constructor(private http: HttpClient) {}

  private page(url: string) {
    return fetchDoc(this.http, this.id, url);
  }

  /**
   * Uses the product search (/search_advanced), not /search: the latter groups platforms into one row per game, links only one
   * product (Android for Chrono Trigger, so the SNES original never appears) and mixes in sequels/spinoffs by an odd relevance.
   * Product rows are one per platform with a release year, in the site's popularity order; rankGames puts exact titles first.
   */
  async searchGames(query: string): Promise<Game[]> {
    const url = `${BASE}/search_advanced?game=${encodeURIComponent(query)}`;
    // A degraded page (no rows and no "No results found" notice) means a cold or half-cleared session, not an empty search.
    // Retry once; then fall back to the grouped /search, so callers never mistake it for "no such game".
    for (let attempt = 0; attempt < 2; attempt++) {
      const text = await fetchText(this.http, this.id, url);
      const out = this.parseProducts(await parseHtml(text));
      if (out.length > 0) return rankGames(out, query);
      if (/No results found matching your parameters/i.test(text)) return [];
    }
    const url2 = `${BASE}/search?game=${encodeURIComponent(query)}`;
    const text = await fetchText(this.http, this.id, url2);
    const out = this.parseSearch(await parseHtml(text));
    if (out.length > 0 || /No results were found/i.test(text)) return rankGames(out, query);
    throw new ProviderError(this.id, 'parse', 'search page came back degraded (no results and no "no results" notice)');
  }

  private parseProducts(doc: Document): Game[] {
    const out: Game[] = [];
    for (const tr of Array.from(doc.querySelectorAll('table tbody tr'))) {
      const tds = tr.querySelectorAll('td');
      const a = tds[1]?.querySelector('a[href]');
      const m = a?.getAttribute('href')?.match(/^\/([a-z0-9-]+)\/(\d+)-[a-z0-9-]+$/i);
      if (!a || !m) continue;
      out.push({ provider: this.id, id: `${m[1]}/${m[2]}`, title: a.textContent?.trim() ?? '', platform: tds[0]?.textContent?.trim() || m[1], year: tds[2]?.textContent?.trim() || undefined, url: resolveUrl(a.getAttribute('href')!, BASE) });
    }
    return out;
  }

  /** Fallback: grouped game search (one row per game, platform slug only). */
  private parseSearch(doc: Document): Game[] {
    const out: Game[] = [];
    for (const row of Array.from(doc.querySelectorAll('.search_result'))) {
      const a = row.querySelector('.sr_name a[href]');
      const m = a?.getAttribute('href')?.match(/^\/([a-z0-9-]+)\/(\d+)-[a-z0-9-]+$/i);
      if (!a || !m) continue;
      const year = row.querySelector('.sr_info')?.textContent?.match(/\b(\d{4}|TBA)\s*$/)?.[1];
      out.push({ provider: this.id, id: `${m[1]}/${m[2]}`, title: a.textContent?.trim() ?? '', platform: m[1], year, url: resolveUrl(a.getAttribute('href')!, BASE) });
    }
    return out;
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    const doc = await this.page(`${game.url}/faqs`);
    const out: GuideRef[] = [];
    for (const li of Array.from(doc.querySelectorAll('ol.gf_guides > li'))) {
      const a = li.querySelector('a.bold[href]');
      const href = a?.getAttribute('href') ?? '';
      // Text guides are "/faqs/<id>"; image maps and charts are "/map/<id>-slug" (one image each).
      const m = href.match(/\/(faqs)\/(\d+)$/) ?? href.match(/\/(map)\/(\d+)-[^/]+$/);
      if (!a || !m) continue;
      const isMap = m[1] === 'map';
      const platform = li.getAttribute('data-platform');
      const meta = li.querySelector('.meta.rec, .meta.float_r')?.textContent ?? '';
      const badges = Array.from((li.querySelector('.meta.bold.ital')?.textContent ?? '').matchAll(/\*([^*]+)\*/g), (b) => b[1]!.trim());
      const ref: GuideRef = {
        provider: this.id,
        id: isMap ? `map/${m[2]}` : m[2]!,
        gameId: game.id,
        title: [a.textContent?.trim(), platform && `(${platform})`].filter(Boolean).join(' '),
        author: li.querySelector('a.link_color')?.textContent?.trim(),
        platform: platform || undefined,
        section: li.closest('.body')?.previousElementSibling?.textContent?.trim() || undefined,
        updated: li.querySelector('.guide_date')?.getAttribute('title') || undefined,
        size: meta.match(/\b\d+KB\b/)?.[0],
        format: isMap ? 'image' : 'txt', // HTML guide rows not seen in fixtures yet
        url: resolveUrl(href, BASE),
        badges: badges.length ? badges : undefined,
      };
      if (!isMap) ref.score = scoreGuide(ref, game.platform); // maps are not candidates for "top guides"
      out.push(ref);
    }
    return out;
  }

  async fetchGuide(ref: GuideRef): Promise<GuideContent> {
    const doc = await this.page(ref.url);
    if (ref.format === 'image') {
      // Map page: one `<img id="gf_map" src="/<plat>/<game>/map/<id>?raw=1">` (on the Cloudflare host, so it must be saved, not hotlinked).
      const images = Array.from(doc.querySelectorAll('#map_container img.gf_map[src]'), (img) => ({ url: resolveUrl(img.getAttribute('src')!, BASE), title: ref.title }));
      if (!images.length) throw new ProviderError(this.id, 'parse', 'no #gf_map image on map page');
      return { kind: 'image', images };
    }
    // A guide is split across consecutive <pre id="faqspan-N"> chunks (~50KB each), cut mid-line: join with no separator.
    const pres = Array.from(doc.querySelectorAll('#faqtext pre'));
    if (pres.length === 0) throw new ProviderError(this.id, 'parse', 'no #faqtext <pre> chunks found');
    return { kind: 'txt', text: pres.map((p) => p.textContent ?? '').join('') };
  }

  /**
   * The game page's header is `<div class="header_image" style="background-image:url(/a/box/3/0/2/20302_thumb.jpg)">`; the same box
   * exists full size as `_front.jpg` (~640px wide, thumbs are 100px).
   */
  async fetchArtUrl(ref: GuideRef): Promise<string | undefined> {
    const doc = await this.page(ref.url.replace(/\/(faqs|map)\/.*$/, ''));
    const thumb = doc.querySelector('.header_image')?.getAttribute('style')?.match(/url\(([^)]+)\)/)?.[1];
    return thumb && resolveUrl(thumb.replace('_thumb.', '_front.'), BASE);
  }
}

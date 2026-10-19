import { parseHtml, resolveUrl } from '../../html';
import { type Game, type GuideContent, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { fetchDoc, fetchText } from '../shared';

const BASE = 'https://www.neoseeker.com';

/**
 * Selectors/endpoints verified against real pages (test/fixtures/neoseeker, captured 2026-10-19).
 * Fetching needs a real browser engine (Cloudflare): see docs/ARCHITECTURE.md.
 *
 * - Search: the site's own header search is JSONP, `/api_proxy/itemtitles/?keywords=&type_filter[0]=Game&callback=display_products`
 *   (found in mobile_core_guest.js). The page-level `/?q=` form is ignored server side. Through a browser fetcher the JSON arrives
 *   wrapped in a <pre> HTML document, so both shapes are handled.
 * - Games live at `/<slug>/`, guide list at `/<slug>/faqs/`, guides at `/<slug>/faqs/<id>-<name>.html`.
 * - Text guides are one page: `#faqtxt > pre` (inline <a> links around game names; textContent drops them).
 */
export class NeoseekerProvider implements GuideProvider {
  readonly id = 'neoseeker' as const;
  readonly name = 'Neoseeker';
  constructor(private http: HttpClient) {}

  async searchGames(query: string): Promise<Game[]> {
    const url = `${BASE}/api_proxy/itemtitles/?keywords=${encodeURIComponent(query)}&type_filter%5B0%5D=Game&callback=display_products`;
    const items = await this.parseSearch(await fetchText(this.http, this.id, url));
    const out: Game[] = [];
    for (const it of items) {
      const slug = String(it.url ?? '').match(/neoseeker\.com\/([^/]+)\/$/)?.[1];
      if (!slug || !it.name) continue;
      out.push({ provider: this.id, id: slug, title: it.name, platform: (it.platforms ?? []).join(', ') || undefined, url: String(it.url) });
    }
    return out;
  }

  /** Exposed for tests: JSONP/HTML-wrapped body -> result array. */
  async parseSearch(body: string): Promise<Array<{ name?: string; url?: string; platforms?: string[] }>> {
    let text = body.trim();
    if (text.startsWith('<')) text = (await parseHtml(text)).body?.textContent?.trim() ?? '';
    const open = text.indexOf('(');
    const close = text.lastIndexOf(')');
    if (open < 0 || close < open) throw new ProviderError(this.id, 'parse', 'search response is not JSONP');
    try {
      const data = JSON.parse(text.slice(open + 1, close));
      if (!Array.isArray(data)) throw new Error('not an array');
      return data;
    } catch (e) {
      throw new ProviderError(this.id, 'parse', `search JSON: ${(e as Error).message}`);
    }
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    let doc: Document;
    try {
      doc = await fetchDoc(this.http, this.id, `${game.url.replace(/\/?$/, '/')}faqs/`);
    } catch (e) {
      if (e instanceof ProviderError && e.status === 404) return []; // newer games have no FAQ section
      throw e;
    }
    const out = new Map<string, GuideRef>();
    let section = '';
    for (const tr of Array.from(doc.querySelectorAll('table.table-list tr'))) {
      if (tr.classList.contains('table-divider')) { section = tr.textContent?.trim() ?? ''; continue; }
      const a = tr.querySelector('td a[href*="/faqs/"]');
      const href = a?.getAttribute('href') ?? '';
      const m = href.match(/\/faqs\/(\d+)-[^/#]+\.html$/);
      if (!a || !m || out.has(m[1]!)) continue; // gallery rows ("#&gid=") are image maps with no standalone page
      const cells = tr.querySelectorAll('td');
      out.set(m[1]!, {
        provider: this.id,
        id: m[1]!,
        gameId: game.id,
        title: a.textContent?.trim() ?? '',
        author: tr.querySelector('td.hidden-xs a')?.textContent?.trim() || cells[2]?.textContent?.trim() || undefined,
        platform: tr.querySelector('td small')?.textContent?.replace(/[()]/g, '').trim() || undefined,
        section: section || undefined,
        updated: cells[1]?.childNodes[0]?.textContent?.trim() || undefined,
        size: cells[3]?.textContent?.trim() || undefined,
        format: 'txt', // refined by fetchGuide: markup guides come back as html
        url: resolveUrl(href, BASE),
      });
    }
    return [...out.values()];
  }

  async fetchGuide(ref: GuideRef): Promise<GuideContent> {
    const doc = await fetchDoc(this.http, this.id, ref.url);
    const pre = doc.querySelector('#faqtxt pre');
    if (pre) return { kind: 'txt', text: pre.textContent ?? '' };
    const markup = doc.querySelector('#markupfaq');
    if (markup) {
      markup.querySelectorAll('script, style, iframe').forEach((n) => n.remove());
      return { kind: 'html', html: markup.innerHTML, baseUrl: ref.url };
    }
    throw new ProviderError(this.id, 'parse', 'no #faqtxt <pre> or #markupfaq found');
  }
}

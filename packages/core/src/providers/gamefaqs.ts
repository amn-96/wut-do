import { looksBlocked, parseHtml, resolveUrl } from '../html';
import { type Game, type GuideContent, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../types';

const BASE = 'https://gamefaqs.gamespot.com';

/**
 * Selectors verified against real pages (test/fixtures/gamefaqs, captured 2026-10-01).
 * Fetching needs a real browser engine (Cloudflare): see docs/ARCHITECTURE.md. Known open issue: search via a plain
 * GET to /search?game= sometimes returns the empty "popular games" page; results appeared reliably only when the search
 * form was submitted in-page. The HttpClient may need a "submit form" capability for search.
 */
export class GameFaqsProvider implements GuideProvider {
  readonly id = 'gamefaqs' as const;
  readonly name = 'GameFAQs';
  constructor(private http: HttpClient) {}

  private async page(url: string) {
    const res = await this.http.get(url);
    if (looksBlocked(res.status, res.text)) throw new ProviderError(this.id, 'blocked', `blocked (${res.status}) at ${url}`);
    if (res.status >= 400) throw new ProviderError(this.id, 'http', `HTTP ${res.status} at ${url}`);
    return parseHtml(res.text);
  }

  async searchGames(query: string): Promise<Game[]> {
    const doc = await this.page(`${BASE}/search?game=${encodeURIComponent(query)}`);
    const out: Game[] = [];
    for (const row of Array.from(doc.querySelectorAll('.search_result'))) {
      const a = row.querySelector('.sr_name a[href]');
      const m = a?.getAttribute('href')?.match(/^\/([a-z0-9-]+)\/(\d+)-[a-z0-9-]+$/i);
      if (!a || !m) continue;
      out.push({ provider: this.id, id: `${m[1]}/${m[2]}`, title: a.textContent?.trim() ?? '', platform: m[1], url: resolveUrl(a.getAttribute('href')!, BASE) });
    }
    return out;
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    const doc = await this.page(`${game.url}/faqs`);
    const out: GuideRef[] = [];
    for (const li of Array.from(doc.querySelectorAll('ol.gf_guides > li'))) {
      const a = li.querySelector('a.bold[href]');
      const href = a?.getAttribute('href') ?? '';
      const m = href.match(/\/faqs\/(\d+)$/);
      if (!a || !m) continue;
      const platform = li.getAttribute('data-platform');
      out.push({
        provider: this.id,
        id: m[1]!,
        gameId: game.id,
        title: [a.textContent?.trim(), platform && `(${platform})`].filter(Boolean).join(' '),
        author: li.querySelector('a.link_color')?.textContent?.trim(),
        format: 'txt', // HTML/image guide rows not seen in fixtures yet
        url: resolveUrl(href, BASE),
      });
    }
    return out;
  }

  async fetchGuide(ref: GuideRef): Promise<GuideContent> {
    const doc = await this.page(ref.url);
    // A guide is split across consecutive <pre id="faqspan-N"> chunks (~50KB each), cut mid-line: join with no separator.
    const pres = Array.from(doc.querySelectorAll('#faqtext pre'));
    if (pres.length === 0) throw new ProviderError(this.id, 'parse', 'no #faqtext <pre> chunks found');
    return { kind: 'txt', text: pres.map((p) => p.textContent ?? '').join('') };
  }
}

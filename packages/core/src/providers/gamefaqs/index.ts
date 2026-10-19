import { parseHtml, resolveUrl } from '../../html';
import { type Game, type GuideContent, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { fetchDoc, fetchText } from '../shared';

const BASE = 'https://gamefaqs.gamespot.com';

/**
 * Selectors verified against real pages (test/fixtures/gamefaqs, captured 2026-10-01).
 * Fetching needs a real browser engine (Cloudflare): see docs/ARCHITECTURE.md. Search is a plain GET to /search?game=; it is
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

  async searchGames(query: string): Promise<Game[]> {
    const url = `${BASE}/search?game=${encodeURIComponent(query)}`;
    // A degraded page (empty "popular games" list, no results and no "No results were found" notice) means a cold or half-cleared
    // session, not an empty search. Retry once before reporting it, so callers never mistake it for "no such game".
    for (let attempt = 0; attempt < 2; attempt++) {
      const text = await fetchText(this.http, this.id, url);
      const out = this.parseSearch(await parseHtml(text));
      if (out.length > 0 || /No results were found/i.test(text)) return out;
    }
    throw new ProviderError(this.id, 'parse', 'search page came back degraded (no results and no "no results" notice)');
  }

  private parseSearch(doc: Document): Game[] {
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
      const m = href.match(/\/faqs\/(\d+)$/); // "/map/<id>-slug" rows (image maps) are not handled yet
      if (!a || !m) continue;
      const platform = li.getAttribute('data-platform');
      const meta = li.querySelector('.meta.rec, .meta.float_r')?.textContent ?? '';
      out.push({
        provider: this.id,
        id: m[1]!,
        gameId: game.id,
        title: [a.textContent?.trim(), platform && `(${platform})`].filter(Boolean).join(' '),
        author: li.querySelector('a.link_color')?.textContent?.trim(),
        platform: platform || undefined,
        section: li.closest('.body')?.previousElementSibling?.textContent?.trim() || undefined,
        updated: li.querySelector('.guide_date')?.getAttribute('title') || undefined,
        size: meta.match(/\b\d+KB\b/)?.[0],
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

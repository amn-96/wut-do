import { looksBlocked, parseHtml, resolveUrl } from '../html';
import { type Game, type GuideContent, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../types';

const BASE = 'https://gamefaqs.gamespot.com';

/**
 * UNVERIFIED SELECTORS. GameFAQs sits behind Cloudflare and blocks datacenter IPs, so these
 * were written from memory of the site layout and have never run against live HTML.
 * First task on a residential connection: capture fixtures (docs/FIXTURES.md) and fix.
 */
export class GameFaqsProvider implements GuideProvider {
  readonly id = 'gamefaqs' as const;
  readonly name = 'GameFAQs';
  constructor(private http: HttpClient) {}

  private async page(url: string) {
    const res = await this.http.get(url);
    if (looksBlocked(res.status, res.text)) throw new ProviderError(this.id, 'blocked', `blocked (${res.status}) at ${url}`);
    if (res.status >= 400) throw new ProviderError(this.id, 'http', `HTTP ${res.status} at ${url}`);
    return { doc: await parseHtml(res.text), url: res.url, html: res.text };
  }

  async searchGames(query: string): Promise<Game[]> {
    const { doc } = await this.page(`${BASE}/search?game=${encodeURIComponent(query)}`);
    const out: Game[] = [];
    // Result rows link to /<platform-slug>/<numeric-id>-<title-slug>
    for (const a of Array.from(doc.querySelectorAll('a[href]'))) {
      const href = a.getAttribute('href') ?? '';
      const m = href.match(/^\/([a-z0-9-]+)\/(\d+)-([a-z0-9-]+)$/i);
      if (!m) continue;
      const [, platform, id] = m;
      if (out.some((g) => g.id === `${platform}/${id}`)) continue;
      out.push({ provider: this.id, id: `${platform}/${id}`, title: a.textContent?.trim() ?? m[3]!, platform, url: resolveUrl(href, BASE) });
    }
    return out;
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    const { doc } = await this.page(`${game.url}/faqs`);
    const out: GuideRef[] = [];
    for (const a of Array.from(doc.querySelectorAll('a[href*="/faqs/"]'))) {
      const href = a.getAttribute('href') ?? '';
      const m = href.match(/\/faqs\/(\d+)$/);
      if (!m) continue;
      out.push({
        provider: this.id,
        id: m[1]!,
        gameId: game.id,
        title: a.textContent?.trim() || `Guide ${m[1]}`,
        format: 'txt', // HTML/map/image guides need per-row detection once fixtures exist
        url: resolveUrl(href, BASE),
      });
    }
    return out;
  }

  async fetchGuide(ref: GuideRef): Promise<GuideContent> {
    const { doc } = await this.page(`${ref.url}?print=1`);
    const pre = doc.querySelector('#faqtext pre, pre');
    if (!pre?.textContent) throw new ProviderError(this.id, 'parse', 'no <pre> guide body found');
    return { kind: 'txt', text: pre.textContent };
  }
}

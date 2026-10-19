import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameFaqsProvider, type HttpClient } from '../src';

const fx = (n: string) => readFileSync(new URL(`./fixtures/gamefaqs/${n}`, import.meta.url), 'utf8');
const stub = (byPath: Record<string, string>): HttpClient => ({
  async get(url) {
    const hit = Object.entries(byPath).find(([k]) => url.includes(k));
    if (!hit) throw new Error(`unexpected url ${url}`);
    return { status: 200, text: hit[1], url };
  },
});

// Fixtures are real third-party pages and are gitignored: run tools/capture-fixtures.sh to create them.
const HAVE = existsSync(new URL('./fixtures/gamefaqs/guide.html', import.meta.url));

describe.skipIf(!HAVE)('GameFaqsProvider (real fixtures)', () => {
  it('parses search results', async () => {
    const games = await new GameFaqsProvider(stub({ '/search': fx('search.html') })).searchGames('chrono trigger');
    const ct = games.find((g) => g.id === 'android/643525');
    expect(ct?.title).toBe('Chrono Trigger');
    expect(ct?.platform).toBe('android');
    expect(games.length).toBeGreaterThan(1);
  });

  it('lists guides with author and platform', async () => {
    const p = new GameFaqsProvider(stub({ '/faqs': fx('faqs.html') }));
    const guides = await p.listGuides({ provider: 'gamefaqs', id: 'snes/563538', title: 'Chrono Trigger', url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger' });
    expect(guides.length).toBe(77);
    const g = guides.find((x) => x.id === '17035');
    expect(g?.author).toBe('Phoenix_1911');
    expect(g?.title).toContain('SNES');
    expect(g).toMatchObject({ platform: 'SNES', size: '463KB', updated: '05/13/2003', section: 'Full Game Guides' });
  });

  it('joins all <pre> chunks of a guide', async () => {
    const p = new GameFaqsProvider(stub({ '/faqs/55027': fx('guide.html') }));
    const c = await p.fetchGuide({ provider: 'gamefaqs', id: '55027', gameId: 'snes/563538', title: 't', format: 'txt', url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs/55027' });
    expect(c.kind).toBe('txt');
    if (c.kind === 'txt') {
      expect(c.text.length).toBeGreaterThan(400_000); // ~10 chunks of ~50KB, not just the first
      expect(c.text).toContain('Chrono Trigger DS FAQ/Walkthrough');
    }
  });
});

describe('GameFaqsProvider search degradation', () => {
  const html = (body: string) => `<html><body>${body}</body></html>`;
  const seq = (...pages: string[]): HttpClient & { n: number } => {
    const c = { n: 0, async get(url: string) { return { status: 200, text: pages[Math.min(c.n++, pages.length - 1)]!, url }; } };
    return c;
  };
  const degraded = html('<div class="popular">Popular games</div>');
  const none = html('<p>No results were found for your search for "zzz". Please check your spelling</p>');

  it('treats the explicit no-results notice as an empty result without retrying', async () => {
    const http = seq(none);
    expect(await new GameFaqsProvider(http).searchGames('zzz')).toEqual([]);
    expect(http.n).toBe(1);
  });

  it('retries a degraded page once, then succeeds', async () => {
    const ok = html('<div class="search_result"><div class="sr_name"><a href="/snes/563538-chrono-trigger">Chrono Trigger</a></div></div>');
    const http = seq(degraded, ok);
    const games = await new GameFaqsProvider(http).searchGames('chrono');
    expect(games.map((g) => g.id)).toEqual(['snes/563538']);
    expect(http.n).toBe(2);
  });

  it('throws when the page stays degraded', async () => {
    await expect(new GameFaqsProvider(seq(degraded)).searchGames('chrono')).rejects.toThrow(/degraded/);
  });
});

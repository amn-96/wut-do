import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NeoseekerProvider, type HttpClient } from '../src';

const fx = (n: string) => readFileSync(new URL(`./fixtures/neoseeker/${n}`, import.meta.url), 'utf8');
const stub = (byPath: Record<string, string>): HttpClient => ({
  async get(url) {
    const hit = Object.entries(byPath).find(([k]) => url.includes(k));
    if (!hit) throw new Error(`unexpected url ${url}`);
    return { status: 200, text: hit[1], url };
  },
});

// Fixtures are real third-party pages and are gitignored: run tools/capture-fixtures.sh to create them.
const HAVE = existsSync(new URL('./fixtures/neoseeker/guide.html', import.meta.url));
const game = { provider: 'neoseeker' as const, id: 'chrono-trigger', title: 'Chrono Trigger', url: 'https://www.neoseeker.com/chrono-trigger/' };

describe.skipIf(!HAVE)('NeoseekerProvider (real fixtures)', () => {
  it('parses the JSONP search API (browser-wrapped <pre> body)', async () => {
    const games = await new NeoseekerProvider(stub({ '/api_proxy/itemtitles/': fx('search.json.html') })).searchGames('chrono trigger');
    const ct = games.find((g) => g.id === 'chrono-trigger');
    expect(ct?.title).toBe('Chrono Trigger');
    expect(ct?.platform).toContain('SNES');
    expect(ct?.url).toBe('https://www.neoseeker.com/chrono-trigger/');
  });

  it('parses a raw JSONP body too', async () => {
    const raw = 'display_products([{"name":"X & Y","platforms":["PC"],"url":"https:\\/\\/www.neoseeker.com\\/x-y\\/"}]);';
    const games = await new NeoseekerProvider(stub({ '/api_proxy/': raw })).searchGames('x');
    expect(games).toEqual([{ provider: 'neoseeker', id: 'x-y', title: 'X & Y', platform: 'PC', url: 'https://www.neoseeker.com/x-y/' }]);
  });

  it('lists guides with author, platform, section and size; skips gallery rows and dupes', async () => {
    const guides = await new NeoseekerProvider(stub({ '/faqs/': fx('faqs.html') })).listGuides(game);
    expect(guides.length).toBeGreaterThan(30);
    expect(new Set(guides.map((g) => g.id)).size).toBe(guides.length);
    const g = guides.find((x) => x.id === '26242');
    expect(g).toMatchObject({ title: '(Import) FAQ/Walkthrough Final', author: 'ATadeo', platform: 'PSX', section: 'General FAQs/Guides', size: '368.5 kb', url: 'https://www.neoseeker.com/chrono-trigger/faqs/26242-f.html' });
    expect(guides.every((x) => /\/faqs\/\d+-/.test(x.url))).toBe(true);
  });

  it('extracts guide text from #faqtxt without markup', async () => {
    const ref = { provider: 'neoseeker' as const, id: '3085264', gameId: game.id, title: 't', format: 'txt' as const, url: 'https://www.neoseeker.com/chrono-trigger/faqs/3085264-enemy-ai.html' };
    const c = await new NeoseekerProvider(stub({ '/faqs/3085264': fx('guide.html') })).fetchGuide(ref);
    expect(c.kind).toBe('txt');
    if (c.kind === 'txt') {
      expect(c.text).toContain('Chrono Trigger Enemy AI Scripts');
      expect(c.text).toContain('>--Section 0. Boring Stuff and Version History--<');
      expect(c.text).not.toContain('<a href');
    }
  });

  it('handles a large single-page guide', async () => {
    const ref = { provider: 'neoseeker' as const, id: '26242', gameId: game.id, title: 't', format: 'txt' as const, url: 'https://www.neoseeker.com/chrono-trigger/faqs/26242-f.html' };
    const c = await new NeoseekerProvider(stub({ '/faqs/26242': fx('guide-large.html') })).fetchGuide(ref);
    expect(c.kind === 'txt' && c.text.length).toBeGreaterThan(300_000);
  });
});

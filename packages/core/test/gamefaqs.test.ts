import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ContentService, GameFaqsProvider, type Game, type HttpClient } from '../src';
import { rankGames } from '../src/providers/gamefaqs/rank';

const fx = (n: string) => readFileSync(new URL(`./fixtures/gamefaqs/${n}`, import.meta.url), 'utf8');
const stub = (byPath: Record<string, string>): HttpClient => ({
  async get(url) {
    const hit = Object.entries(byPath).find(([k]) => url.includes(k));
    if (!hit) throw new Error(`unexpected url ${url}`);
    return { status: 200, text: hit[1], url };
  },
});

// Fixtures are real third-party pages and are gitignored: run scripts/capture-fixtures.sh to create them.
const HAVE = existsSync(new URL('./fixtures/gamefaqs/guide.html', import.meta.url));

describe.skipIf(!HAVE)('GameFaqsProvider (real fixtures)', () => {
  it('parses the grouped search (fallback page)', async () => {
    const games = await new GameFaqsProvider(stub({ '/search_advanced': '<html></html>', '/search?': fx('search.html') })).searchGames('chrono trigger');
    const ct = games.find((g) => g.id === 'android/643525');
    expect(ct?.title).toBe('Chrono Trigger');
    expect(ct?.platform).toBe('android');
    expect(ct?.year).toBe('1995');
    expect(games.length).toBeGreaterThan(1);
  });

  it.skipIf(!existsSync(new URL('./fixtures/gamefaqs/search-products.html', import.meta.url)))('ranks the original SNES release first for "chrono trigger"', async () => {
    const games = await new GameFaqsProvider(stub({ '/search_advanced': fx('search-products.html') })).searchGames('chrono trigger');
    expect(games[0]).toMatchObject({ id: 'snes/563538', title: 'Chrono Trigger', platform: 'SNES', year: '1995' });
    // every exact-title platform row precedes any other title, oldest release first
    const exact = games.filter((g) => g.title === 'Chrono Trigger');
    expect(exact.length).toBe(7);
    expect(games.slice(0, 7)).toEqual(exact);
    expect(exact.map((g) => g.year)).toEqual(['1995', '1999', '2008', '2011', '2011', '2011', '2018']);
  });

  it('lists guides with author and platform', async () => {
    const p = new GameFaqsProvider(stub({ '/faqs': fx('faqs.html') }));
    const guides = await p.listGuides({ provider: 'gamefaqs', id: 'snes/563538', title: 'Chrono Trigger', url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger' });
    expect(guides.filter((x) => x.format === 'txt').length).toBe(77);
    const g = guides.find((x) => x.id === '17035');
    expect(g?.author).toBe('Phoenix_1911');
    expect(g?.title).toContain('SNES');
    expect(g).toMatchObject({ platform: 'SNES', size: '463KB', updated: '05/13/2003', section: 'Full Game Guides' });
  });

  it('lists image maps as image guides, unscored', async () => {
    const guides = await new GameFaqsProvider(stub({ '/faqs': fx('faqs.html') })).listGuides({ provider: 'gamefaqs', id: 'snes/563538', title: 'Chrono Trigger', url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger' });
    const maps = guides.filter((x) => x.format === 'image');
    expect(maps.length).toBeGreaterThan(20);
    expect(maps.find((x) => x.id === 'map/7704')).toMatchObject({ title: '1000 AD Guardia Forest Map (SNES)', author: 'snesmaster1', section: 'Maps and Charts', badges: ['Highest Rated'], url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/map/7704-1000-ad-guardia-forest-map' });
    expect(maps.every((x) => x.score === undefined)).toBe(true);
  });

  it.skipIf(!existsSync(new URL('./fixtures/gamefaqs/map.html', import.meta.url)))('fetches a map page as its raw image', async () => {
    const ref = { provider: 'gamefaqs' as const, id: 'map/7704', gameId: 'snes/563538', title: 'Guardia Forest', format: 'image' as const, url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/map/7704-1000-ad-guardia-forest-map' };
    const c = await new GameFaqsProvider(stub({ '/map/7704': fx('map.html') })).fetchGuide(ref);
    expect(c).toEqual({ kind: 'image', images: [{ url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/map/7704?raw=1', title: 'Guardia Forest' }] });
  });

  it('scores guides from list signals and sorts by them', async () => {
    const game: Game = { provider: 'gamefaqs', id: 'snes/563538', title: 'Chrono Trigger', platform: 'SNES', url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger' };
    const svc = new ContentService([new GameFaqsProvider(stub({ '/faqs': fx('faqs.html') }))]);
    const all = await svc.listGuides(game);
    expect(all.map((g) => g.score)).toEqual([...all.map((g) => g.score)].sort((a, b) => b! - a!));
    expect(all.find((g) => g.id === '55027')?.badges).toEqual(['Most Recommended', 'FAQ of the Month Winner: December 2008']);
    const top = await svc.topGuides(game);
    // Most Recommended full walkthroughs, SNES ones first; the DS "FAQ of the Month" winner takes the third slot
    expect(top.map((g) => g.id)).toEqual(['17035', '8268', '55027']);
    expect((await svc.topGuides(game, 5)).length).toBe(5);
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

  it.skipIf(!existsSync(new URL('./fixtures/gamefaqs/guide-html.html', import.meta.url)))('fetches an HTML guide as one chapter per ?page=N, without the cross-page contents list', async () => {
    const p = new GameFaqsProvider(stub({ '?page=1': fx('guide-html.html'), '/faqs/72649': fx('guide-html.html') }), { pageDelayMs: 0 });
    const ref = { provider: 'gamefaqs' as const, id: '72649', gameId: 'ps/197341', title: 't', format: 'txt' as const, url: 'https://gamefaqs.gamespot.com/ps/197341-final-fantasy-vii/faqs/72649' };
    const c = await p.fetchGuide(ref);
    expect(c.kind).toBe('pages');
    if (c.kind !== 'pages') return;
    expect(c.pages.map((x) => x.url)).toEqual([ref.url, `${ref.url}?page=1`]);
    expect(c.pages[0]!.html).not.toContain('ftoc');
    expect(c.pages[0]!.html).toContain('src="https://gamefaqs.gamespot.com/a/faqs/49/72649-1.jpg"');
    expect(c.pages[0]!.html).toContain('Trophy Name');
    expect(p.view({ kind: 'pages', pages: c.pages }).css).toContain('table.ffaq');
  });
});

describe('rankGames', () => {
  const g = (title: string, year?: string): Game => ({ provider: 'gamefaqs', id: title + year, title, year, url: '' });
  it('orders exact, prefix, all-words, rest; ties by release then site order', () => {
    const out = rankGames([g('Chrono Cross', '1999'), g('Super Chrono Trigger Bros'), g('Chrono Trigger: Remake', '2030'), g('Chrono Trigger', '2008'), g('Chrono Trigger', '1995'), g('Chrono Trigger', 'TBA')], 'Chrono  Trigger!');
    expect(out.map((x) => x.title + (x.year ?? ''))).toEqual(['Chrono Trigger1995', 'Chrono Trigger2008', 'Chrono TriggerTBA', 'Chrono Trigger: Remake2030', 'Super Chrono Trigger Bros', 'Chrono Cross1999']);
  });
  it('ignores a leading "the" and diacritics', () => {
    expect(rankGames([g('Pokemon Red'), g('The Legend of Zelda')], 'legend of zelda')[0]!.title).toBe('The Legend of Zelda');
    expect(rankGames([g('Other'), g('Pokémon Red')], 'pokemon red')[0]!.title).toBe('Pokémon Red');
  });
});

describe('GameFaqsProvider search degradation', () => {
  const html = (body: string) => `<html><body>${body}</body></html>`;
  const seq = (...pages: string[]): HttpClient & { n: number } => {
    const c = { n: 0, async get(url: string) { return { status: 200, text: pages[Math.min(c.n++, pages.length - 1)]!, url }; } };
    return c;
  };
  const degraded = html('<div class="popular">Popular games</div>');
  const none = html('<p>No results found matching your parameters.</p>');
  const productRow = '<table><tbody><tr><td>SNES</td><td><a href="/snes/563538-chrono-trigger">Chrono Trigger</a></td><td>1995</td></tr></tbody></table>';

  it('treats the explicit no-results notice as an empty result without retrying', async () => {
    const http = seq(none);
    expect(await new GameFaqsProvider(http).searchGames('zzz')).toEqual([]);
    expect(http.n).toBe(1);
  });

  it('retries a degraded page once, then succeeds', async () => {
    const http = seq(degraded, html(productRow));
    const games = await new GameFaqsProvider(http).searchGames('chrono');
    expect(games.map((g) => g.id)).toEqual(['snes/563538']);
    expect(http.n).toBe(2);
  });

  it('falls back to the grouped search when the product page stays degraded', async () => {
    const grouped = html('<div class="search_result"><div class="sr_name"><a href="/android/643525-chrono-trigger">Chrono Trigger</a></div></div>');
    const http = seq(degraded, degraded, grouped);
    expect((await new GameFaqsProvider(http).searchGames('chrono')).map((g) => g.id)).toEqual(['android/643525']);
    expect(http.n).toBe(3);
  });

  it('throws when every page stays degraded', async () => {
    await expect(new GameFaqsProvider(seq(degraded)).searchGames('chrono')).rejects.toThrow(/degraded/);
  });
});

describe.skipIf(!existsSync(new URL('./fixtures/gamefaqs/game.html', import.meta.url)))('GameFaqsProvider art (real fixture)', () => {
  it('finds the full-size box from the game page, whichever guide it is asked from', async () => {
    const p = new GameFaqsProvider(stub({ '/snes/563538-chrono-trigger': fx('game.html') }));
    const ref = { provider: 'gamefaqs' as const, id: '55027', gameId: 'snes/563538', title: 'FAQ', format: 'txt' as const, url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/faqs/55027' };
    expect(await p.fetchArtUrl(ref)).toBe('https://gamefaqs.gamespot.com/a/box/3/0/2/20302_front.jpg');
    expect(await p.fetchArtUrl({ ...ref, id: 'map/7704', format: 'image', url: 'https://gamefaqs.gamespot.com/snes/563538-chrono-trigger/map/7704-1000-ad-guardia-forest-map' })).toBe('https://gamefaqs.gamespot.com/a/box/3/0/2/20302_front.jpg');
  });
});


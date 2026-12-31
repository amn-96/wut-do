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

// Fixtures are real third-party pages and are gitignored: run scripts/capture-fixtures.sh to create them.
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

  it('maps a walkthrough url in search results back to the game', async () => {
    const raw = 'display_products([{"name":"Castlevania: Dawn of Sorrow","platforms":["DS"],"url":"https:\\/\\/www.neoseeker.com\\/castlevania-dawn-of-sorrow\\/walkthrough"}]);';
    const [g] = await new NeoseekerProvider(stub({ '/api_proxy/': raw })).searchGames('dawn of sorrow');
    expect(g).toMatchObject({ id: 'castlevania-dawn-of-sorrow', url: 'https://www.neoseeker.com/castlevania-dawn-of-sorrow/' });
  });

  it('lists guides with author, platform, section and size; no dupes', async () => {
    const guides = await new NeoseekerProvider(stub({ '/faqs/': fx('faqs.html') })).listGuides(game);
    const text = guides.filter((g) => g.format !== 'image');
    expect(text.length).toBeGreaterThan(30);
    expect(new Set(guides.map((g) => g.id)).size).toBe(guides.length);
    const g = guides.find((x) => x.id === '26242');
    expect(g).toMatchObject({ title: '(Import) FAQ/Walkthrough Final', author: 'ATadeo', platform: 'PSX', section: 'General FAQs/Guides', size: '368.5 kb', url: 'https://www.neoseeker.com/chrono-trigger/faqs/26242-f.html' });
    expect(text.every((x) => /\/faqs\/\d+-/.test(x.url))).toBe(true);
  });

  it('lists gallery rows (maps) as image guides with the full-size URL', async () => {
    const guides = await new NeoseekerProvider(stub({ '/faqs/': fx('faqs.html') })).listGuides(game);
    const imgs = guides.filter((g) => g.format === 'image');
    expect(imgs.length).toBe(82); // 88 rows, some images listed twice
    expect(imgs.find((g) => g.id === 'img-126236')).toMatchObject({ title: 'Heckran Cave Map (GIF)', author: 'StarFighters76', size: '31.8 kb', url: 'https://faqs.neoseeker.com/Games/Playstation/chrono_trigger_heckran_cave.gif' });
    expect(imgs.find((g) => g.id === 'img-227318')?.url).toBe('https://faqs.neoseeker.com/Games/SNES/chrono_trigger_end.png');
    expect(imgs.every((g) => !/_thumb\./.test(g.url))).toBe(true);
    const c = await new NeoseekerProvider(stub({})).fetchGuide(imgs[0]!); // no request: the image is the guide
    expect(c).toEqual({ kind: 'image', images: [{ url: imgs[0]!.url, title: imgs[0]!.title }] });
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

const HAVE_WIKI = existsSync(new URL('./fixtures/neoseeker/walkthrough.html', import.meta.url));
const dos = { provider: 'neoseeker' as const, id: 'castlevania-dawn-of-sorrow', title: 'Castlevania: Dawn of Sorrow', url: 'https://www.neoseeker.com/castlevania-dawn-of-sorrow/' };
const WT = 'https://www.neoseeker.com/castlevania-dawn-of-sorrow/walkthrough';

describe.skipIf(!HAVE_WIKI)('NeoseekerProvider wiki walkthroughs (real fixtures)', () => {
  it('lists the wiki walkthrough first when the FAQ page links it', async () => {
    const guides = await new NeoseekerProvider(stub({ '/faqs/': fx('faqs-walkthrough.html') })).listGuides(dos);
    expect(guides[0]).toMatchObject({ id: 'castlevania-dawn-of-sorrow/walkthrough', format: 'html', url: WT, section: 'Neoseeker Walkthrough' });
    expect(guides.length).toBeGreaterThan(5);
    const ct = await new NeoseekerProvider(stub({ '/faqs/': fx('faqs.html') })).listGuides(game);
    expect(ct.some((g) => g.url.endsWith('/walkthrough'))).toBe(false);
  });

  it('falls back to the walkthrough when the game has no FAQ section', async () => {
    const http: HttpClient = { async get(url) { return url.endsWith('/faqs/') ? { status: 404, text: 'nope', url } : { status: 200, text: fx('walkthrough.html'), url }; } };
    expect((await new NeoseekerProvider(http).listGuides(dos)).map((g) => g.id)).toEqual(['castlevania-dawn-of-sorrow/walkthrough']);
  });

  it('reads the ordered, de-duplicated TOC with groups', async () => {
    const { parseWikiToc } = await import('../src/providers/neoseeker');
    const { parseHtml } = await import('../src/html');
    const toc = parseWikiToc(await parseHtml(fx('walkthrough.html')), WT);
    expect(toc[0]).toEqual({ title: 'Introduction', url: WT, group: undefined });
    expect(toc[1]).toMatchObject({ title: 'Prelude', group: 'Walkthrough' });
    expect(new Set(toc.map((t) => t.url)).size).toBe(toc.length);
    const modes = toc.filter((t) => t.url.includes('Alternate_Game_Modes'));
    expect(modes).toEqual([{ title: 'Alternate Game Modes', url: `${WT}/Alternate_Game_Modes`, group: 'Alternate Game Modes' }]);
    expect(toc.at(-1)).toMatchObject({ title: 'Library', group: 'Appendices' });
    expect(toc.some((t) => /Special:/.test(t.url))).toBe(false);
  });

  it('fetches every page in order into one cleaned pages guide', async () => {
    const seen: string[] = [];
    const http: HttpClient = { async get(url) { seen.push(url); return { status: 200, text: fx(url === WT ? 'walkthrough.html' : 'walkthrough-page.html'), url }; } };
    const progress: number[] = [];
    const ref = { provider: 'neoseeker' as const, id: 'castlevania-dawn-of-sorrow/walkthrough', gameId: dos.id, title: 't', format: 'html' as const, url: WT };
    const c = await new NeoseekerProvider(http, { pageDelayMs: 0 }).fetchGuide(ref, { onProgress: (d) => progress.push(d) });
    if (c.kind !== 'pages') throw new Error(`kind ${c.kind}`);
    expect(seen[0]).toBe(WT);
    expect(seen.length).toBe(c.pages.length); // root page reused, not fetched twice
    expect(progress).toEqual(c.pages.map((_, i) => i + 1));
    expect(c.pages[0]!.html).toContain('That I possessed the power');
    const village = c.pages[2]!;
    expect(village.html).toContain('Soul Rate');
    expect(village.html).toContain('src="https://cdn.staticneo.com/');
    for (const p of c.pages) expect(p.html).not.toMatch(/<script|<iframe|div-gpt-ad|<!--/);
  });

  it('skips a page Cloudflare blocks mid-walkthrough, and fetchPage fills it in later', async () => {
    const ref = { provider: 'neoseeker' as const, id: 'castlevania-dawn-of-sorrow/walkthrough', gameId: dos.id, title: 't', format: 'html' as const, url: WT };
    let blocked = true;
    const http: HttpClient = { async get(url) {
      if (url.endsWith('/Prelude') && blocked) return { status: 403, text: '<title>Just a moment...</title>', url };
      return { status: 200, text: fx(url === WT ? 'walkthrough.html' : 'walkthrough-page.html'), url };
    } };
    const provider = new NeoseekerProvider(http, { pageDelayMs: 0 });
    const guide = await provider.fetchGuide(ref);
    if (guide.kind !== 'pages') throw new Error('expected pages');
    const skipped = guide.pages.filter((p) => p.missing);
    expect(skipped.map((p) => p.url)).toEqual([expect.stringMatching(/\/Prelude$/)]);
    expect(guide.pages.length).toBeGreaterThan(1);
    expect((await provider.fetchPage(ref, skipped[0]!)).missing).toBe(true);
    blocked = false;
    const filled = await provider.fetchPage(ref, skipped[0]!);
    expect(filled).toMatchObject({ url: skipped[0]!.url, title: skipped[0]!.title });
    expect(filled.missing).toBeUndefined();
  });
});

const HAVE_HTML = existsSync(new URL('./fixtures/neoseeker/guide-html.html', import.meta.url));

describe.skipIf(!HAVE_HTML)('NeoseekerProvider HTML guides (real fixtures)', () => {
  it('returns cleaned html for a guide with no <pre>', async () => {
    const url = 'https://www.neoseeker.com/parasiteeve2/faqs/3065457-parasite-eve-ii.html';
    const ref = { provider: 'neoseeker' as const, id: '3065457', gameId: 'parasiteeve2', title: 't', format: 'txt' as const, url };
    const c = await new NeoseekerProvider(stub({ '/faqs/3065457': fx('guide-html.html') })).fetchGuide(ref);
    if (c.kind !== 'html') throw new Error(`kind ${c.kind}`);
    expect(c.html).toContain('<div class="toc">');
    expect(c.html).toContain('<a name="Overview / FAQ">');
    expect(c.html).toContain('<span class="gs-spoiler">2</span>');
    expect(c.html).not.toContain('hidden_text');
    expect(c.html).not.toContain('product-hub-nav');
    expect(c.html).not.toMatch(/<script|<iframe|<!--/);
    expect(c.html).toContain('src="https://i.neoseeker.com/ffi/1238458/202.jpg"');
  });
});

describe.skipIf(!existsSync(new URL('./fixtures/neoseeker/game.html', import.meta.url)))('NeoseekerProvider art (real fixture)', () => {
  it('finds the box image on the game page', async () => {
    const p = new NeoseekerProvider(stub({ '/chrono-trigger/': fx('game.html') }));
    const ref = { provider: 'neoseeker' as const, id: '1', gameId: 'chrono-trigger', title: 'FAQ', format: 'txt' as const, url: 'https://www.neoseeker.com/chrono-trigger/faqs/1-a.html' };
    expect(await p.fetchArtUrl(ref)).toBe('https://cdn.staticneo.com/mp/1990/chrono_trigger_mini.gif');
  });
});


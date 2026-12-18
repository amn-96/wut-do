import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type HttpClient, PixelGuidesProvider, imageUrls } from '../src';

const fx = (n: string) => readFileSync(new URL(`./fixtures/pixelguides/${n}`, import.meta.url), 'utf8');
const pages: Record<string, string> = {};
const stub = (): HttpClient => ({
  async get(url) {
    const text = pages[url];
    if (text === undefined) throw new Error(`unexpected url ${url}`);
    return { status: 200, text, url };
  },
});

// Fixtures are real third-party pages and are gitignored: tests skip when absent.
const HAVE = existsSync(new URL('./fixtures/pixelguides/ct-root.html', import.meta.url));
const B = 'https://pixelguides.org';
const ct = { provider: 'pixelguides' as const, id: 'chrono-trigger', title: 'Chrono Trigger', url: `${B}/chrono-trigger/`, platform: 'Super Nintendo', year: '1995' };
const provider = () => new PixelGuidesProvider(stub(), { pageDelayMs: 0 });

describe.skipIf(!HAVE)('PixelGuidesProvider (real fixtures)', () => {
  it('finds games from llms.txt with console and year, not chapters', async () => {
    pages[`${B}/llms.txt`] = fx('llms.txt');
    expect(await provider().searchGames('chrono')).toEqual([ct]);
    const all = await provider().searchGames('');
    expect(all.length).toBe(70);
    expect(all.every((g) => new URL(g.url).pathname.split('/').filter(Boolean).length === 1)).toBe(true);
    expect(await provider().searchGames('ocarina of time')).toEqual([]);
  });

  it('lists the walkthrough first, then each reference page', async () => {
    pages[ct.url] = fx('ct-root.html');
    const guides = await provider().listGuides(ct);
    expect(guides[0]).toMatchObject({ id: 'chrono-trigger', primary: true, title: 'Chrono Trigger Walkthrough', url: ct.url });
    expect(guides.find((g) => g.id === 'chrono-trigger/bosses')).toMatchObject({ section: 'Reference', url: `${B}/chrono-trigger/bosses/` });
    expect(guides.slice(1).every((g) => g.section === 'Reference' && !g.primary)).toBe(true);
  });

  it('downloads the hub intro plus all 12 chapters in order, cleaned', async () => {
    pages[ct.url] = fx('ct-root.html');
    for (const m of fx('ct-root.html').matchAll(/class="chapter [^"]*" href="([^"]+)"/g)) pages[B + m[1]] = fx('ct-chapter.html');
    const progress: number[] = [];
    const [ref] = await provider().listGuides(ct);
    const guide = await provider().fetchGuide(ref!, { onProgress: (d) => progress.push(d) });
    if (guide.kind !== 'pages') throw new Error('expected pages');
    expect(guide.pages.map((p) => p.title).slice(0, 3)).toEqual(['Introduction', 'The Millennial Fair and the First Gate', 'Manoria Cathedral and Rescuing Leene']);
    expect(guide.pages).toHaveLength(13);
    expect(progress.at(-1)).toBe(12);
    expect(guide.pages[0]!.html).toContain('Where do you start in Chrono Trigger?');

    const html = guide.pages[1]!.html;
    expect(html).toContain('Talk to Gaspar, the Old Man');
    expect(html).toContain('class="source-warn"');
    expect(html).not.toMatch(/<script|<svg|onerror|style="|source-toc|guide-nav|Related pages in this guide|source-fullres/);
    const urls = imageUrls({ kind: 'pages', pages: [{ title: 'x', url: 'x', html }] });
    expect(urls.length).toBeGreaterThan(40);
    expect(urls.every((u) => u.startsWith('https://img.pixelguides.org/'))).toBe(true);
  });

  it('a reference page is one html guide', async () => {
    pages[`${B}/chrono-trigger/bosses/`] = fx('ct-bosses.html');
    const guide = await provider().fetchGuide({ provider: 'pixelguides', id: 'chrono-trigger/bosses', gameId: 'chrono-trigger', title: 'Bosses', format: 'html', url: `${B}/chrono-trigger/bosses/` });
    expect(guide).toMatchObject({ kind: 'html', html: expect.stringContaining('img.pixelguides.org/img/chrono-trigger/sprites/boss/yakra.webp') });
  });

  it('art is the hub share image', async () => {
    pages[ct.url] = fx('ct-root.html');
    expect(await provider().fetchArtUrl({ gameId: 'chrono-trigger' } as never)).toBe(`${B}/img/chrono-trigger/search/hub-16x9.webp`);
  });
});

import { describe, expect, it } from 'vitest';
import { ContentService, type Game, type GuideProvider, type GuideRef, type HttpClient, guideKey, imageUrls, localizeImages, toViewDoc } from '../src';

const game: Game = { provider: 'neoseeker', id: 'g', title: 'Game', url: 'https://x/g/' };
const ref: GuideRef = { provider: 'neoseeker', id: '1', gameId: 'g', title: 'Walkthrough', format: 'txt', url: 'https://x/g/faqs/1-a.html' };

function fake() {
  const calls = { search: 0, list: 0, fetch: 0 };
  const provider: GuideProvider = {
    id: 'neoseeker', name: 'Fake',
    async searchGames() { calls.search++; return [game]; },
    async listGuides() { calls.list++; return [ref]; },
    async fetchGuide() { calls.fetch++; return { kind: 'txt', text: 'hello\n\nworld' }; },
  };
  return { provider, calls };
}

describe('ContentService', () => {
  it('reuses search/list results within the ttl, refetches after', async () => {
    const { provider, calls } = fake();
    let t = 0;
    const svc = new ContentService([provider], undefined, { listTtlMs: 1000, now: () => t });
    await svc.searchGames('neoseeker', 'Chrono'); await svc.searchGames('neoseeker', ' chrono ');
    expect(calls.search).toBe(1);
    t = 2000;
    await svc.searchGames('neoseeker', 'chrono');
    expect(calls.search).toBe(2);
  });

  it('stamps gameTitle onto listed guides', async () => {
    const svc = new ContentService([fake().provider]);
    expect((await svc.listGuides(game))[0]?.gameTitle).toBe('Game');
  });

  it('saves on first fetch, serves from the store after, and dedupes concurrent fetches', async () => {
    const { provider, calls } = fake();
    const svc = new ContentService([provider]);
    await Promise.all([svc.getGuide(ref), svc.getGuide(ref)]);
    await svc.getGuide(ref);
    expect(calls.fetch).toBe(1);
    expect(await svc.isSaved(ref)).toBe(true);
    await svc.getGuide(ref, { refresh: true });
    expect(calls.fetch).toBe(2);
  });

  it('manages the offline library', async () => {
    const svc = new ContentService([fake().provider]);
    await svc.getGuide({ ...ref, gameTitle: 'Game' });
    const lib = await svc.library();
    expect(lib).toHaveLength(1);
    expect(lib[0]).toMatchObject({ key: guideKey(ref), bytes: 12 });
    expect(await svc.libraryBytes()).toBe(12);
    await svc.removeSaved(lib[0]!.key);
    expect(await svc.library()).toHaveLength(0);
  });

  it('does not save a guide whose fetch failed', async () => {
    const { provider } = fake();
    provider.fetchGuide = async () => { throw new Error('blocked'); };
    const svc = new ContentService([provider]);
    await expect(svc.getGuide(ref)).rejects.toThrow('blocked');
    expect(await svc.library()).toHaveLength(0);
  });
});

describe('saved images', () => {
  const html = '<p><img src="https://img/a.png"><img alt="x" src="https://img/b.gif?x=1&amp;y=2"><img src="https://img/a.png"><img src="data:image/gif;base64,R0"></p>';
  const bytes = (n: number) => new Uint8Array(n);
  const http = (fail: string[] = []): HttpClient & { seen: string[] } => {
    const seen: string[] = [];
    return {
      seen,
      async get() { throw new Error('no text fetches'); },
      async getBytes(url) {
        seen.push(url);
        if (fail.includes(url)) return { status: 404, type: 'text/html', bytes: bytes(10) };
        return { status: 200, type: 'image/png; charset=binary', bytes: bytes(url.includes('b.gif') ? 300 : 100) };
      },
    };
  };
  const htmlGuide = (): GuideProvider => ({ ...fake().provider, async fetchGuide() { return { kind: 'html', html, baseUrl: 'https://x/' }; } });

  it('collects http(s) <img> URLs once each, decoding entities', () => {
    expect(imageUrls({ kind: 'html', html, baseUrl: '' })).toEqual(['https://img/a.png', 'https://img/b.gif?x=1&y=2']);
    expect(imageUrls({ kind: 'pages', pages: [{ title: 'p', url: 'u', html }, { title: 'q', url: 'v', html: '<img src="https://img/c.jpg">' }] })).toHaveLength(3);
    expect(imageUrls({ kind: 'image', images: [{ url: 'https://img/m.png' }] })).toEqual(['https://img/m.png']);
    expect(imageUrls({ kind: 'txt', text: '<img src="https://img/a.png">' })).toEqual([]);
  });

  it('saves images with the guide, skipping failures, non-images and over-limit ones', async () => {
    const h = http(['https://img/a.png']);
    const svc = new ContentService([htmlGuide()], undefined, { http: h });
    const c = await svc.getGuide(ref);
    expect(Object.keys(c.assets ?? {})).toEqual(['https://img/b.gif?x=1&y=2']);
    expect(c.assets!['https://img/b.gif?x=1&y=2']!.type).toBe('image/png');
    expect((await svc.library())[0]!.bytes).toBe(html.length + 300);

    const capped = new ContentService([htmlGuide()], undefined, { http: http(), assetLimits: { maxImageBytes: 200 } });
    expect(Object.keys((await capped.getGuide(ref)).assets ?? {})).toEqual(['https://img/a.png']);
    const budget = new ContentService([htmlGuide()], undefined, { http: http(), assetLimits: { maxGuideBytes: 150, concurrency: 1 } });
    expect(Object.keys((await budget.getGuide(ref)).assets ?? {})).toEqual(['https://img/a.png']);
  });

  it('reports image progress and saves text-only when the client has no getBytes', async () => {
    const seen: string[] = [];
    await new ContentService([htmlGuide()], undefined, { http: http() }).getGuide(ref, { onProgress: (d, t, phase) => seen.push(`${phase} ${d}/${t}`) });
    expect(seen).toEqual(['images 1/2', 'images 2/2']);
    const c = await new ContentService([htmlGuide()], undefined, { http: { async get() { throw new Error('x'); } } }).getGuide(ref);
    expect(c.assets).toBeUndefined();
  });

  it('points saved images at local URLs and leaves the rest remote', () => {
    const out = localizeImages(html, (u) => (u === 'https://img/b.gif?x=1&y=2' ? 'blob:b' : undefined));
    expect(out).toContain('<img alt="x" src="blob:b">');
    expect(out.match(/https:\/\/img\/a\.png/g)).toHaveLength(2);
  });
});

describe('toViewDoc', () => {
  it('turns txt into blocks + toc and passes html through', () => {
    const d = toViewDoc({ kind: 'txt', text: 'one\n\ntwo' });
    expect(d.kind === 'text' && d.blocks.length).toBe(2);
    expect(toViewDoc({ kind: 'html', html: '<p>x</p>', baseUrl: 'https://x/' }).kind).toBe('html');
  });
});

import { describe, expect, it } from 'vitest';
import { ContentService, MemoryRecordStore, type GameRecord, type Game, type GuideEmbedding, MemoryGuideStore, type GuideProvider, type GuideRef, type HttpClient, ZeldaDungeonProvider, guideKey, imageUrls, joinPages, localizeImages, nextToFill, toViewDoc } from '../src';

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

describe('queued tasks', () => {
  it('runs a non-guide download in turn, keeps its failure for retry, and stops it on cancel', async () => {
    const svc = new ContentService([fake().provider]);
    const seen: string[] = [];
    svc.subscribeDownloads(() => { const { current } = svc.downloads(); if (current) seen.push(`${current.ref.title} ${current.done}/${current.total}`); });
    let fail = true;
    const task = { provider: 'task' as const, id: 'dex', title: 'Pokédex', async run(progress: (done: number, total: number) => void) { progress(1, 2); if (fail) throw new Error('offline'); } };
    await svc.enqueue(task);
    expect(svc.downloads().failed.map((f) => f.error)).toEqual(['offline']);
    fail = false;
    await svc.enqueue(task);
    expect(seen).toContain('Pokédex 1/2');
    expect(svc.downloads()).toMatchObject({ current: undefined, queued: [], failed: [] });
    const cancelled = svc.enqueue({ ...task, async run(progress) { svc.cancelDownload(task); progress(2, 2); } });
    await cancelled;
    expect(svc.downloads().failed).toEqual([]);
  });
});

describe('library shelf', () => {
  const r = (id: string, gameId: string, gameTitle: string): GuideRef => ({ provider: 'neoseeker', id, gameId, gameTitle, title: `Guide ${id}`, format: 'txt', url: `https://x/${id}` });
  const setup = () => {
    let t = 1000;
    const provider: GuideProvider = { ...fake().provider, async fetchGuide(g) { return { kind: 'txt', text: `text of ${g.id}` }; } };
    const games = new MemoryRecordStore<GameRecord>();
    const svc = new ContentService([provider], undefined, { now: () => (t += 10), games });
    return { svc, games, provider };
  };

  it('groups by game, pinned first, then most recently read', async () => {
    const { svc } = setup();
    for (const g of [r('1', 'ct', 'Chrono Trigger'), r('2', 'ct', 'Chrono Trigger'), r('3', 'pe', 'Parasite Eve'), r('4', 'dos', 'Dawn of Sorrow')]) await svc.getGuide(g);
    expect((await svc.libraryGames()).map((g) => g.title)).toEqual(['Dawn of Sorrow', 'Parasite Eve', 'Chrono Trigger']); // by save time
    await svc.markRead('neoseeker:1');
    let games = await svc.libraryGames();
    expect(games.map((g) => g.title)).toEqual(['Chrono Trigger', 'Dawn of Sorrow', 'Parasite Eve']);
    expect(games[0]!.guides.map((g) => g.key)).toEqual(['neoseeker:1', 'neoseeker:2']);
    await svc.setPinned('neoseeker:pe', true);
    await svc.setFinished('neoseeker:dos', true);
    games = await svc.libraryGames();
    expect(games.map((g) => [g.title, g.pinned, g.finished])).toEqual([['Parasite Eve', true, false], ['Chrono Trigger', false, false], ['Dawn of Sorrow', false, true]]);
    expect((await svc.libraryGames('  chrono ')).map((g) => g.title)).toEqual(['Chrono Trigger']);
    expect(await svc.libraryGames('zelda')).toEqual([]);
  });

  it('keeps bookmarks per guide, persists game records, and forgets a deleted guide', async () => {
    const { svc, games, provider } = setup();
    await svc.getGuide(r('1', 'ct', 'CT'));
    const a = await svc.addBookmark('neoseeker:1', { label: "Magus' Castle", pos: { line: 4210 } });
    await svc.addBookmark('neoseeker:1', { label: 'Page 3', pos: { page: 2, frac: 0.4 } });
    expect((await svc.bookmarks('neoseeker:1')).map((b) => b.label)).toEqual(["Magus' Castle", 'Page 3']);
    await svc.removeBookmark('neoseeker:1', a.id);
    expect((await svc.bookmarks('neoseeker:1')).map((b) => b.pos)).toEqual([{ page: 2, frac: 0.4 }]);
    await svc.markRead('neoseeker:1');
    // a new service over the same stores sees the same state
    const again = new ContentService([provider], undefined, { games });
    expect((await again.bookmarks('neoseeker:1')).length).toBe(1);
    await svc.removeSaved('neoseeker:1');
    expect((await games.all())[0]!.guides).toEqual([]);
    expect((await games.all())[0]!.lastGuide).toBeUndefined();
  });

  it('re-download replaces the copy only on success', async () => {
    let fail = false, n = 0;
    const provider: GuideProvider = { ...fake().provider, async fetchGuide() { if (fail) throw new Error('blocked'); return { kind: 'txt', text: `v${++n}` }; } };
    const svc = new ContentService([provider]);
    await svc.getGuide(ref);
    fail = true;
    await expect(svc.getGuide(ref, { refresh: true })).rejects.toThrow('blocked');
    expect(await svc.getGuide(ref)).toEqual({ kind: 'txt', text: 'v1' });
    fail = false;
    expect(await svc.getGuide(ref, { refresh: true })).toEqual({ kind: 'txt', text: 'v2' });
    expect(await svc.getGuide(ref)).toEqual({ kind: 'txt', text: 'v2' });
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
    expect((await capped.library())[0]!.failedImages).toEqual([]);
    const budget = new ContentService([htmlGuide()], undefined, { http: http(), assetLimits: { maxGuideBytes: 150, concurrency: 1 } });
    expect(Object.keys((await budget.getGuide(ref)).assets ?? {})).toEqual(['https://img/a.png']);
  });

  it('saves a guide with its blocked pages as placeholders, and retryPages refetches only those', async () => {
    let blocked = true;
    const refetched: string[] = [];
    const page = (n: number) => ({ title: `P${n}`, url: `https://x/${n}`, html: `<p>${n}</p>` });
    const pagesGuide: GuideProvider = {
      ...fake().provider,
      async fetchGuide() { return { kind: 'pages', pages: [page(1), { ...page(2), html: '', missing: true }, page(3)] }; },
      async fetchPage(_ref, stub) {
        refetched.push(stub.url);
        return blocked ? { ...stub, missing: true } : { ...page(2), html: '<p>2</p><img src="https://img/a.png">' };
      },
    };
    const svc = new ContentService([pagesGuide], undefined, { http: http() });
    await svc.getGuide(ref);
    expect((await svc.library())[0]!.missingPages).toBe(1);

    expect(await svc.retryPages(guideKey(ref))).toBe(1);
    blocked = false;
    expect(await svc.retryPages(guideKey(ref))).toBe(0);
    expect(refetched).toEqual(['https://x/2', 'https://x/2']);
    const content = await svc.getGuide(ref);
    expect(content.kind === 'pages' && content.pages.map((p) => p.html)).toEqual(['<p>1</p>', '<p>2</p><img src="https://img/a.png">', '<p>3</p>']);
    expect(Object.keys(content.assets!)).toEqual(['https://img/a.png']);
    expect((await svc.library())[0]!.missingPages).toBe(0);
  });

  it('records images that failed to save and retries only those', async () => {
    const h = http(['https://img/a.png']);
    const svc = new ContentService([htmlGuide()], undefined, { http: h });
    await svc.getGuide(ref);
    expect((await svc.library())[0]!.failedImages).toEqual(['https://img/a.png']);

    h.seen.length = 0;
    h.getBytes = async (url) => { h.seen.push(url); return { status: 200, type: 'image/png', bytes: bytes(50) }; };
    expect(await svc.retryImages(guideKey(ref))).toBe(0);
    expect(h.seen).toEqual(['https://img/a.png']);
    const [saved] = await svc.library();
    expect(saved).toMatchObject({ failedImages: [], bytes: html.length + 300 + 50 });
    expect(Object.keys((await svc.getGuide(ref)).assets!)).toHaveLength(2);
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

describe('progressive scroll-mode pages', () => {
  const pages = [0, 1, 2, 3].map((n) => ({ title: `P${n}`, url: `u${n}`, html: '<p>x</p>'.repeat(100 * (n + 1)) }));

  it('joinPages keeps live pages whole and turns the rest into sized placeholders in order', () => {
    const html = joinPages(pages, new Set([1, 2]));
    const sections = html.split('\n');
    expect(sections.map((s) => /gs-pending/.test(s))).toEqual([true, false, false, true]);
    expect(sections[1]).toContain('<h1 class="gs-page-title">P1</h1>');
    const heights = [0, 3].map((i) => Number(/height:(\d+)px/.exec(sections[i]!)![1]));
    expect(heights[1]).toBeGreaterThan(heights[0]! * 3);
    expect(joinPages(pages)).not.toContain('gs-pending');
  });

  it('nextToFill picks the nearest unfilled page, forward on ties, and -1 when done', () => {
    expect(nextToFill([true, true, false, false, false], 1)).toBe(2);
    expect(nextToFill([false, true, true, true, false], 2)).toBe(4);
    expect(nextToFill([false, false, true, false, false], 2)).toBe(3);
    expect(nextToFill([true, false, true], 2)).toBe(1);
    expect(nextToFill([true, true], 0)).toBe(-1);
  });
});

describe('download order', () => {
  it('fetches each page\'s images before the next page, and reports them under that page', async () => {
    const ZD = 'https://www.zeldadungeon.net';
    const pages: Record<string, string> = {
      [`${ZD}/zelda-test-walkthrough/`]: `<div class="page-content"><p>Intro</p><ul><li><a href="${ZD}/zelda-test-walkthrough/one/">One</a></li><li><a href="${ZD}/zelda-test-walkthrough/two/">Two</a></li></ul></div>`,
      [`${ZD}/zelda-test-walkthrough/one/`]: `<div class="page-content"><p>One</p><img src="${ZD}/a.png"></div>`,
      [`${ZD}/zelda-test-walkthrough/two/`]: `<div class="page-content"><p>Two</p><img src="${ZD}/b.png"><img src="${ZD}/a.png"></div>`,
    };
    const requests: string[] = [];
    const http = {
      get: async (url: string) => { requests.push(url); return { status: 200, text: pages[url]!, url }; },
      getBytes: async (url: string) => { requests.push(url); return { status: 200, type: 'image/png', bytes: new Uint8Array([1]) }; },
    };
    const svc = new ContentService([new ZeldaDungeonProvider(http, { pageDelayMs: 0 })], undefined, { http });
    const steps: string[] = [];
    const zdRef: GuideRef = { provider: 'zeldadungeon', id: 'zelda-test-walkthrough', gameId: 'zelda-test-walkthrough', title: 'Test Quest Walkthrough', format: 'html', url: `${ZD}/zelda-test-walkthrough/` };
    const content = await svc.getGuide(zdRef, { onProgress: (done, total, phase, images) => steps.push(`${phase} ${done}/${total}${images ? ` img ${images.done}/${images.total}` : ''}`) });

    // The cover-art lookup that follows a first save is not part of the download.
    expect(requests.slice(0, 5).map((url) => url.slice(ZD.length))).toEqual(['/zelda-test-walkthrough/', '/zelda-test-walkthrough/one/', '/a.png', '/zelda-test-walkthrough/two/', '/b.png']);
    expect(steps).toEqual(['pages 1/2', 'pages 1/2 img 1/1', 'pages 2/2', 'pages 2/2 img 1/1']);
    expect(Object.keys(content.assets!)).toHaveLength(2);
  });
});

describe('storage use', () => {
  const body = { kind: 'txt' as const, text: 'x'.repeat(100), assets: { 'https://x/a.png': { type: 'image/png', bytes: new Uint8Array(40) } } };
  const setup = () => {
    const games = new MemoryRecordStore<GameRecord>();
    const vectors = new Map<string, GuideEmbedding>();
    const embeddings = { get: async (key: string) => vectors.get(key), put: async (made: GuideEmbedding) => { vectors.set(made.key, made); }, remove: async (key: string) => { vectors.delete(key); } };
    const provider: GuideProvider = { ...fake().provider, async fetchGuide() { return structuredClone(body); } };
    const store = new MemoryGuideStore();
    const service = () => new ContentService([provider], store, { games, embeddings });
    return { games, vectors, embeddings, service };
  };

  it('counts each part of a game and of the library, with the unexplained rest as other', async () => {
    const { embeddings, service } = setup();
    const svc = service();
    await svc.getGuide(ref);
    await embeddings.put({ key: guideKey(ref), model: 'm', hash: 'h', vectors: new Float32Array(8) });
    await svc.savePosition(guideKey(ref), { line: 3 });
    const game = await svc.storageUse('neoseeker:g');
    expect(game).toMatchObject({ text: 100, images: 40, covers: 0, embeddings: 32, other: 0 });
    expect(game.progress).toBeGreaterThan(0);
    const library = await svc.storageUse(undefined, 10_000);
    expect(library.other).toBe(10_000 - 100 - 40 - library.progress - 32);
  });

  it('measures the images of a guide saved before they were recorded', async () => {
    const { games, service } = setup();
    await service().getGuide(ref);
    const [old] = await games.all();
    delete old!.guides[0]!.imageBytes;
    await games.put(old!);
    expect(await service().storageUse('neoseeker:g')).toMatchObject({ text: 100, images: 40 });
    expect((await games.all())[0]!.guides[0]!.imageBytes).toBe(40);
  });

  it('counts and clears the on-device vectors along with the server ones', async () => {
    const stores = [setup().embeddings, setup().embeddings];
    const svc = new ContentService([fake().provider], new MemoryGuideStore(), { embeddings: stores[0]!, localEmbeddings: stores[1]! });
    await svc.openGuide(ref);
    for (const store of stores) await store.put({ key: guideKey(ref), model: 'm', hash: 'h', vectors: new Float32Array(8) });
    expect((await svc.storageUse()).embeddings).toBe(64);
    await svc.clearSearchData();
    expect((await svc.storageUse()).embeddings).toBe(0);
  });

  it('lists each store of a guide on its own and deletes one without the other', async () => {
    const stores = [setup().embeddings, setup().embeddings];
    const svc = new ContentService([fake().provider], new MemoryGuideStore(), { embeddings: stores[0]!, localEmbeddings: stores[1]! });
    await svc.openGuide(ref);
    for (const store of stores) await store.put({ key: guideKey(ref), model: 'm', hash: 'h', vectors: new Float32Array(8) });
    const listed = await svc.searchStores();
    expect(listed.map(({ guide, onDevice, bytes }) => [guide.key, onDevice, bytes])).toEqual([[guideKey(ref), false, 32], [guideKey(ref), true, 32]]);
    await listed[0]!.remove();
    expect((await svc.searchStores()).map((store) => store.onDevice)).toEqual([true]);
  });
  it('clears embeddings and keeps saved answers; progress of a deleted game still counts', async () => {
    const { vectors, embeddings, service } = setup();
    const svc = service();
    await svc.getGuide(ref);
    await embeddings.put({ key: guideKey(ref), model: 'm', hash: 'h', vectors: new Float32Array(8) });
    await svc.saveSearch(guideKey(ref), { id: 's', question: 'where?', answer: 'left [1]', passages: [], createdAt: 1 });
    await svc.clearSearchData();
    expect(vectors.size).toBe(0);
    expect((await svc.storageUse()).embeddings).toBe(0);
    expect((await svc.searches(guideKey(ref)))[0]?.answer).toBe('left [1]');
    await svc.removeGame('neoseeker:g', true);
    const after = await svc.storageUse();
    expect(after).toMatchObject({ text: 0, images: 0 });
    expect(after.progress).toBeGreaterThan(0);
  });
});

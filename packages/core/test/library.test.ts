import { describe, expect, it } from 'vitest';
import { ContentService, type ContentServiceOptions, MemoryRecordStore, type GameRecord, MemoryGuideStore, type GuideProvider, type GuideRef, type ByteHttpClient, type HttpClient, type HubCover, type LegacyData, resumeGuide, gamesFromLegacy, mergeGame, mergeState, parseBackup, serializeBackup } from '../src';

const ref = (id: string, gameId: string, gameTitle: string): GuideRef => ({ provider: 'neoseeker', id, gameId, gameTitle, title: `Guide ${id}`, format: 'txt', url: `https://x/${id}` });
const provider: GuideProvider = {
  id: 'neoseeker', name: 'Fake',
  async searchGames() { return []; },
  async listGuides() { return []; },
  async fetchGuide(g) { return { kind: 'txt', text: `text of ${g.id}` }; },
};
const newService = (t = 1000) => {
  let now = t;
  const games = new MemoryRecordStore<GameRecord>(), guides = new MemoryGuideStore();
  return { svc: new ContentService([provider], guides, { games, now: () => (now += 10) }), games, guides };
};

describe('legacy migration', () => {
  it('folds guide list, shelf and per-device maps into one record per game', () => {
    const legacy: LegacyData = {
      guides: [
        { key: 'neoseeker:1', ref: ref('1', 'ct', 'Chrono Trigger'), savedAt: 5, bytes: 10 },
        { key: 'neoseeker:2', ref: ref('2', 'ct', 'Chrono Trigger'), savedAt: 6, bytes: 20 },
        { key: 'neoseeker:3', ref: ref('3', 'pe', 'Parasite Eve'), savedAt: 7, bytes: 30 },
      ],
      shelf: { pinned: ['neoseeker:ct'], finished: ['neoseeker:pe'], lastRead: { 'neoseeker:1': 100, 'neoseeker:2': 200 }, bookmarks: { 'neoseeker:2': [{ id: 'b', label: 'Castle', pos: { line: 9 }, createdAt: 1 }] } },
      positions: { 'neoseeker:2': { line: 4210 } },
      reflow: { 'neoseeker:1': true },
    };
    const [ct, pe] = gamesFromLegacy(legacy);
    expect(ct).toMatchObject({ key: 'neoseeker:ct', title: 'Chrono Trigger', pinned: true, finished: false, lastGuide: 'neoseeker:2' });
    expect(ct!.guides.map((g) => [g.key, g.lastReadAt, g.position, g.reflow, g.bookmarks.length])).toEqual([['neoseeker:1', 100, undefined, true, 0], ['neoseeker:2', 200, { line: 4210 }, undefined, 1]]);
    expect(pe).toMatchObject({ finished: true, pinned: false, lastGuide: undefined });
  });
});

describe('backup', () => {
  async function seeded() {
    const s = newService();
    await s.svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await s.svc.getGuide(ref('3', 'pe', 'Parasite Eve'));
    await s.svc.markRead('neoseeker:1');
    await s.svc.savePosition('neoseeker:1', { line: 77 });
    await s.svc.addBookmark('neoseeker:1', { label: 'Castle', pos: { line: 50 } });
    await s.svc.setPinned('neoseeker:ct', true);
    return s;
  }

  it('round-trips through a file into an empty app, binary images included, without any settings', async () => {
    const a = await seeded();
    const png = Uint8Array.from([0, 1, 2, 250, 255]);
    const withImage: GuideProvider = { ...provider, async fetchGuide() { return { kind: 'html', html: '<img src="u">', baseUrl: 'x', assets: { u: { type: 'image/png', bytes: png } } }; } };
    const withArt = new ContentService([withImage], a.guides, { games: a.games });
    await withArt.getGuide(ref('9', 'ct', 'Chrono Trigger'));

    const text = serializeBackup(await withArt.exportGames());
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['exportedAt', 'format', 'games', 'notes', 'version']);
    expect(text).not.toMatch(/apiKey/);

    const b = newService();
    expect(await b.svc.importBackup(parseBackup(text))).toBe(2);
    expect((await b.svc.libraryGames()).map((g) => [g.title, g.pinned, g.guides.length])).toEqual([['Chrono Trigger', true, 2], ['Parasite Eve', false, 1]]);
    expect(await b.svc.bookmarks('neoseeker:1')).toHaveLength(1);
    expect((await b.svc.savedGuide('neoseeker:1'))!.position).toEqual({ line: 77 });
    expect(await b.svc.getGuide(ref('1', 'ct', 'x'))).toEqual({ kind: 'txt', text: 'text of 1' });
    expect(await b.guides.get('neoseeker:9')).toMatchObject({ assets: { u: { bytes: png } } });
  });

  it('exports only the requested games', async () => {
    const { svc } = await seeded();
    const backup = await svc.exportGames(['neoseeker:pe']);
    expect(backup.games.map((g) => g.game.key)).toEqual(['neoseeker:pe']);
    expect(Object.keys(backup.games[0]!.content)).toEqual(['neoseeker:3']);
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackup('{"hello":1}')).toThrow('Not a WutDo backup');
  });

  it('reads backups exported under the old Game Guide Duo and Guide Shelf names', () => {
    expect(parseBackup('{"format":"game-guide-duo-backup","version":1,"games":[]}').games).toEqual([]);
    expect(parseBackup('{"format":"guide-shelf-backup","version":1,"games":[]}').games).toEqual([]);
  });

  it('merges into an existing game: unions guides and bookmarks, newest read state and newest copy win, flags are kept', async () => {
    const a = await seeded();
    const file = serializeBackup(await a.svc.exportGames());

    const b = newService(5000); // later clock: everything saved here is newer than the file's copies
    await b.svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await b.svc.getGuide(ref('2', 'ct', 'Chrono Trigger'));
    await b.svc.markRead('neoseeker:1');
    await b.svc.savePosition('neoseeker:1', { line: 5 });
    await b.svc.addBookmark('neoseeker:1', { label: 'Local', pos: { line: 1 } });
    await b.svc.setFinished('neoseeker:ct', true);
    const localCopy = (await b.svc.savedGuide('neoseeker:1'))!.savedAt;

    await b.svc.importBackup(parseBackup(file));
    const ct = (await b.svc.libraryGames()).find((g) => g.key === 'neoseeker:ct')!;
    expect(ct.guides.map((g) => g.key).sort()).toEqual(['neoseeker:1', 'neoseeker:2']);
    expect(ct).toMatchObject({ pinned: true, finished: true });
    const one = (await b.svc.savedGuide('neoseeker:1'))!;
    expect(one.savedAt).toBe(localCopy);
    expect(one.position).toEqual({ line: 5 });
    expect(one.bookmarks.map((x) => x.label).sort()).toEqual(['Castle', 'Local']);
  });

  it('keeps AI summaries with the guide: newest first, regenerating replaces, removing deletes, backups carry and union them', async () => {
    const a = await seeded();
    const sum = (id: string, createdAt: number, reply = '{}') => ({ id, title: 'Chapter 2', reply, linked: ['Bow'], pos: { line: 3 }, createdAt });
    await a.svc.saveSummary('neoseeker:1', sum('x', 1));
    await a.svc.saveSummary('neoseeker:1', sum('y', 2));
    await a.svc.saveSummary('neoseeker:1', sum('x', 1, 'again'));
    expect((await a.svc.summaries('neoseeker:1')).map((x) => [x.id, x.reply])).toEqual([['y', '{}'], ['x', 'again']]);

    const b = newService(5000);
    await b.svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await b.svc.saveSummary('neoseeker:1', sum('z', 3));
    await b.svc.importBackup(parseBackup(serializeBackup(await a.svc.exportGames())));
    expect((await b.svc.summaries('neoseeker:1')).map((x) => x.id)).toEqual(['z', 'y', 'x']);

    await b.svc.removeSummary('neoseeker:1', 'y');
    expect((await b.svc.summaries('neoseeker:1')).map((x) => x.id)).toEqual(['z', 'x']);
  });

  it('keeps searches with their links: asking again replaces the answer, and they survive a backup and a delete that keeps progress', async () => {
    const a = await seeded();
    const passage = { heading: 'Cave', snippet: 'go left', pos: { page: 2, frac: 0.4 }, quote: 'go left', used: true };
    const search = (id: string, question: string, answer: string, createdAt: number) => ({ id, question, answer, passages: [passage], createdAt });
    await a.svc.saveSearch('neoseeker:1', search('x', 'Where is the bow?', 'In a cave.', 1));
    await a.svc.saveSearch('neoseeker:1', search('y', 'Who is Magus?', 'A wizard.', 2));
    await a.svc.saveSearch('neoseeker:1', search('z', 'where is the bow?', 'Go left.', 3));
    const kept = [search('x', 'where is the bow?', 'Go left.', 3), search('y', 'Who is Magus?', 'A wizard.', 2)];
    expect(await a.svc.searches('neoseeker:1')).toEqual(kept);

    const b = newService(5000);
    await b.svc.importBackup(parseBackup(serializeBackup(await a.svc.exportGames())));
    expect(await b.svc.searches('neoseeker:1')).toEqual(kept);

    await a.svc.removeGame('neoseeker:ct', true);
    await a.svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    expect(await a.svc.searches('neoseeker:1')).toEqual(kept);
    await a.svc.removeSearch('neoseeker:1', 'x');
    expect((await a.svc.searches('neoseeker:1')).map((s) => s.id)).toEqual(['y']);
  });

  it('keeps the newest 75 AI entries, summaries and searches together, also when two devices merge', async () => {
    const summary = (n: number) => ({ id: `s${n}`, title: 't', reply: '{}', linked: [], pos: {}, createdAt: n });
    const search = (n: number) => ({ id: `q${n}`, question: `q${n}`, answer: 'a', passages: [], createdAt: n });
    const { svc } = await seeded();
    for (let n = 1; n <= 40; n++) { await svc.saveSummary('neoseeker:1', summary(n * 2)); await svc.saveSearch('neoseeker:1', search(n * 2 + 1)); }
    const [summaries, searches] = [await svc.summaries('neoseeker:1'), await svc.searches('neoseeker:1')];
    expect(summaries.length + searches.length).toBe(75);
    expect([summaries.at(-1)!.createdAt, searches.at(-1)!.createdAt]).toEqual([8, 7]);

    const phone = { bookmarks: [], summaries: Array.from({ length: 50 }, (_, i) => summary(i)) };
    const handheld = { bookmarks: [], searches: Array.from({ length: 50 }, (_, i) => search(i + 100)) };
    const merged = mergeState(undefined, phone, handheld);
    expect([merged.summaries!.length, merged.searches!.length, merged.summaries![0]!.id]).toEqual([25, 50, 's25']);
    expect(mergeState(undefined, handheld, phone)).toEqual(merged);
  });

  it('mergeGame fills blanks from the import but keeps local title and art', () => {
    const base = { sources: [], meta: {}, guides: [], pinned: false, finished: false };
    const merged = mergeGame({ ...base, key: 'k', title: 'Mine' }, { ...base, key: 'k', title: 'Theirs', platform: 'SNES', art: { url: 'u' } });
    expect(merged).toMatchObject({ title: 'Mine', platform: 'SNES', art: { url: 'u' } });
  });
});

describe('game art', () => {
  const png = Uint8Array.of(137, 80, 78, 71);
  const setup = (artUrl: () => Promise<string | undefined>, coverArt?: () => Promise<string | undefined>) => {
    const calls = { art: 0, bytes: 0 };
    const withArt: GuideProvider = { ...provider, async fetchArtUrl() { calls.art++; return artUrl(); } };
    const http: HttpClient = { async get() { throw new Error('unused'); }, async getBytes() { calls.bytes++; return { status: 200, type: 'image/png; charset=x', bytes: png }; } };
    const games = new MemoryRecordStore<GameRecord>();
    return { svc: new ContentService([withArt], new MemoryGuideStore(), { games, http, coverArt: coverArt && { find: coverArt, http: http as ByteHttpClient } }), calls, games, http };
  };

  it('is scraped and saved with the record when a game is first saved, once', async () => {
    const { svc, calls } = setup(async () => 'https://x/box.png');
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    await svc.getGuide(ref('2', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    const [game] = await svc.libraryGames();
    expect(game!.art).toEqual({ url: 'https://x/box.png', image: { type: 'image/png', bytes: png }, small: true });
    expect(calls).toEqual({ art: 1, bytes: 1 });
  });

  it('backfills a game saved before art existed, and a failed scrape just leaves the tile art-less', async () => {
    const { svc, calls } = setup(async () => { throw new Error('blocked'); });
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    expect(await svc.ensureArt('neoseeker:ct')).toBe(false);
    expect((await svc.libraryGames())[0]!.art).toBeUndefined();
    expect(calls.art).toBe(1);
  });

  it('is dropped with the game', async () => {
    const { svc } = setup(async () => 'https://x/box.png');
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    await svc.removeGame('neoseeker:ct', false);
    expect(await svc.libraryGames()).toEqual([]);
    expect(await svc.isSaved(ref('1', 'ct', 'x'))).toBe(false);
  });

  it('prefers the cover source (RomM), replacing scraped art, and falls back to scraping when it has no match', async () => {
    let cover: string | undefined;
    const { svc, games, http } = setup(async () => 'https://x/box.png', async () => cover);
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    expect((await svc.libraryGames())[0]!.art?.url).toBe('https://x/box.png');

    cover = 'https://romm/cover.png';
    const again = new ContentService([], new MemoryGuideStore(), { games, http, coverArt: { find: async () => cover, http: http as ByteHttpClient } }); // next app start
    const [scraped] = await again.libraryGames();
    expect(again.wantsArt(scraped!)).toBe(true);
    expect(await again.ensureArt('neoseeker:ct')).toBe(true);
    const [game] = await again.libraryGames();
    expect(game!.art).toMatchObject({ url: 'https://romm/cover.png', source: 'cover' });
    expect(again.wantsArt(game!)).toBe(false);
  });

  it('saves only the shrunk copy, converting art an older version saved full size', async () => {
    const full = { type: 'image/png', bytes: new Uint8Array([1, 2, 3, 4]) }, small = { type: 'image/webp', bytes: new Uint8Array([9]) };
    const games = new MemoryRecordStore<GameRecord>(), hubCovers = new MemoryRecordStore<HubCover>();
    const old: GameRecord = { key: 'neoseeker:old', title: 'Old', sources: [], guides: [], meta: {}, pinned: false, finished: false, art: { url: 'u', image: full, source: 'cover', thumb: full } as GameRecord['art'] };
    await games.put(old);
    await hubCovers.put({ key: 'neoseeker:ct', image: full });
    const svc = new ContentService([], new MemoryGuideStore(), { games, hubCovers, shrinkArt: async () => small });
    await svc.shrinkSavedArt(old.key);
    expect((await games.all())[0]!.art).toEqual({ url: 'u', image: small, source: 'cover', small: true });
    expect(await svc.keptHubCover(ref('1', 'ct', 'Chrono Trigger'))).toEqual(small);
    expect(await hubCovers.all()).toEqual([{ key: 'neoseeker:ct', image: small, small: true }]);
  });

  it('looks a hub guide\'s cover up once and keeps it for the next app start', async () => {
    const hubCovers = new MemoryRecordStore<HubCover>();
    const searched: string[] = [];
    const image = { status: 200, type: 'image/png', bytes: new Uint8Array([1, 2]) };
    const start = () => new ContentService([], new MemoryGuideStore(), { hubCovers, coverArt: { find: async (game) => { searched.push(game.title); return game.title === 'Unknown' ? undefined : 'https://romm/cover.png'; }, http: { getBytes: async () => image } as unknown as ByteHttpClient } });
    const known = ref('1', 'ct', 'Chrono Trigger'), unknown = ref('2', 'un', 'Unknown');
    for (const svc of [start(), start()]) {
      expect(await svc.hubCover(known)).toEqual({ type: 'image/png', bytes: image.bytes });
      expect(await svc.hubCover(unknown)).toBeUndefined();
    }
    expect(searched).toEqual(['Chrono Trigger', 'Unknown', 'Unknown']);
  });
});

describe('resume', () => {
  it('opens the last-read guide, else the most recent one', async () => {
    const { svc } = newService();
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await svc.getGuide(ref('2', 'ct', 'Chrono Trigger'));
    expect(resumeGuide((await svc.libraryGames())[0]!).key).toBe('neoseeker:2');
    await svc.markRead('neoseeker:1');
    expect(resumeGuide((await svc.libraryGames())[0]!).key).toBe('neoseeker:1');
  });
});

describe('download queue', () => {
  const gate = () => { let open!: () => void; const wait = new Promise<void>((r) => (open = r)); return { wait, open }; };
  const queueService = (fetchGuide: GuideProvider['fetchGuide']) => new ContentService([{ ...provider, fetchGuide }], new MemoryGuideStore(), { games: new MemoryRecordStore<GameRecord>() });
  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('downloads one guide at a time, in the order queued, and reports progress', async () => {
    const log: string[] = [];
    const first = gate();
    const svc = queueService(async (g, o) => {
      log.push(`start ${g.id}`);
      if (g.id === '1') { o?.onProgress?.(1, 2); await first.wait; o?.onProgress?.(2, 2); }
      log.push(`end ${g.id}`);
      return { kind: 'txt', text: g.id };
    });
    const seen: string[] = [];
    svc.subscribeDownloads(() => { const { current, queued } = svc.downloads(); seen.push(`${current ? `${current.ref.id}:${current.done}/${current.total}` : '-'} +${queued.length}`); });
    const jobs = [svc.enqueue(ref('1', 'g', 'G')), svc.enqueue(ref('2', 'g', 'G')), svc.enqueue(ref('3', 'g', 'G'))];
    await flush();
    expect(log).toEqual(['start 1']);
    expect(svc.downloads().current?.ref.id).toBe('1');
    expect(svc.downloads().queued.map((r) => r.id)).toEqual(['2', '3']);
    first.open();
    await Promise.all(jobs);
    expect(log).toEqual(['start 1', 'end 1', 'start 2', 'end 2', 'start 3', 'end 3']);
    expect(seen).toContain('1:1/2 +2');
    expect(seen).toContain('1:2/2 +2');
    expect(svc.downloads()).toMatchObject({ current: undefined, queued: [], failed: [] });
    expect((await svc.library()).map((g) => g.key).sort()).toEqual(['neoseeker:1', 'neoseeker:2', 'neoseeker:3']);
  });

  it('a failed download is reported and does not block the next; retrying clears the failure', async () => {
    let fail = true;
    const svc = queueService(async (g) => { if (g.id === '1' && fail) throw new Error('boom'); return { kind: 'txt', text: g.id }; });
    await Promise.all([svc.enqueue(ref('1', 'g', 'G')), svc.enqueue(ref('2', 'g', 'G'))]);
    expect(svc.downloads().failed.map((f) => [f.ref.id, f.error])).toEqual([['1', 'boom']]);
    expect(await svc.isSaved(ref('2', 'g', 'G'))).toBe(true);
    fail = false;
    await svc.enqueue(ref('1', 'g', 'G'));
    expect(svc.downloads().failed).toEqual([]);
    expect(await svc.isSaved(ref('1', 'g', 'G'))).toBe(true);
  });

  it('queueing the same guide twice downloads it once; a saved guide is skipped unless refreshed', async () => {
    let fetches = 0;
    const svc = queueService(async (g) => { fetches++; return { kind: 'txt', text: g.id }; });
    const a = svc.enqueue(ref('1', 'g', 'G'));
    expect(svc.enqueue(ref('1', 'g', 'G'))).toBe(a);
    await a;
    await svc.enqueue(ref('1', 'g', 'G'));
    expect(fetches).toBe(1);
    await svc.enqueue(ref('1', 'g', 'G'), { refresh: true });
    expect(fetches).toBe(2);
  });

  it('cancelling stops the running download at its next progress report and drops queued ones, saving neither', async () => {
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const fetched: string[] = [];
    const svc = queueService(async (g, opts) => {
      fetched.push(g.id);
      if (g.id === '1') { await held; opts?.onProgress?.(1, 2); }
      return { kind: 'txt', text: g.id };
    });
    const running = svc.enqueue(ref('1', 'g', 'G'));
    const waiting = svc.enqueue(ref('2', 'g', 'G'));
    const next = svc.enqueue(ref('3', 'g', 'G'));
    await new Promise((r) => setTimeout(r));
    svc.cancelDownload(ref('1', 'g', 'G'));
    svc.cancelDownload(ref('2', 'g', 'G'));
    expect(svc.downloads().current).toBeUndefined();
    release();
    await Promise.all([running, waiting, next]);
    expect(fetched).toEqual(['1', '3']);
    expect((await svc.library()).map((g) => g.key)).toEqual(['neoseeker:3']);
    expect(svc.downloads()).toMatchObject({ current: undefined, queued: [], failed: [] });
  });

});

describe('kept progress', () => {
  const ct = ref('1', 'ct', 'Chrono Trigger');
  async function readAndDelete(keepNotes: boolean) {
    const s = newService();
    await s.svc.getGuide(ct);
    await s.svc.markRead('neoseeker:1');
    await s.svc.savePosition('neoseeker:1', { line: 420 });
    await s.svc.addBookmark('neoseeker:1', { label: 'Castle', pos: { line: 9 } });
    await s.svc.setPinned('neoseeker:ct', true);
    await s.svc.removeGame('neoseeker:ct', keepNotes);
    return s;
  }

  it('comes back when a deleted guide is downloaded again; the game itself starts fresh', async () => {
    const { svc } = await readAndDelete(true);
    expect(await svc.libraryGames()).toEqual([]);
    await svc.getGuide(ct);
    const [game] = await svc.libraryGames();
    expect(game!.pinned).toBe(false);
    expect(game!.guides[0]).toMatchObject({ position: { line: 420 }, bookmarks: [{ label: 'Castle' }] });
    expect(game!.guides[0]!.lastReadAt).toBeDefined();
  });

  it('is forgotten when the delete unticks it, and by Delete all', async () => {
    const forgot = await readAndDelete(false);
    await forgot.svc.getGuide(ct);
    const fresh = (await forgot.svc.libraryGames())[0]!.guides[0]!;
    expect([fresh.bookmarks, fresh.position, fresh.lastReadAt]).toEqual([[], undefined, undefined]);

    const cleared = await readAndDelete(true);
    await cleared.svc.clearLibrary();
    await cleared.svc.getGuide(ct);
    expect((await cleared.svc.libraryGames())[0]!.guides[0]!.bookmarks).toEqual([]);
  });

  it('travels in a full backup to another device', async () => {
    const a = await readAndDelete(true);
    const b = newService();
    await b.svc.importBackup(parseBackup(serializeBackup(await a.svc.exportGames())));
    await b.svc.getGuide(ct);
    expect((await b.svc.libraryGames())[0]!.guides[0]).toMatchObject({ position: { line: 420 }, bookmarks: [{ label: 'Castle' }] });
  });

  it('gives a hub guide the sources of a saved game, and lets RomM replace a kept fallback', async () => {
    const hubCovers = new MemoryRecordStore<HubCover>(), png = Uint8Array.of(137, 80, 78, 71);
    const http = { get: async () => { throw new Error('unused'); }, getBytes: async () => ({ status: 200, type: 'image/png', bytes: png }) } as HttpClient;
    const source = (url?: string) => ({ find: async () => url, http: http as ByteHttpClient });
    const romm = source('romm'), grid = source('grid'), ra = source('ra'), box = source('box');
    const site: GuideProvider = { ...provider, fetchArtUrl: async () => 'https://site/cover.png' };
    const start = async (opts: ContentServiceOptions) => {
      await new ContentService([site], new MemoryGuideStore(), { http, hubCovers, ...opts }).hubCover(ref('1', 'ct', 'Chrono Trigger'));
      return (await hubCovers.all())[0]!.source;
    };
    expect(await start({ coverArt: source() })).toBe('other'); // the guide site's
    // Each source replaces the kept cover of the one below it, and none below replaces it back.
    expect(await start({ libretroArt: box })).toBe('libretro');
    expect(await start({ libretroArt: box, fallbackArt: ra })).toBe('retroachievements');
    expect(await start({ libretroArt: box, fallbackArt: ra, steamGridArt: grid })).toBe('steamgriddb');
    expect(await start({ steamGridArt: grid, coverArt: romm })).toBe('cover');
    expect(await start({ libretroArt: box, fallbackArt: ra, steamGridArt: grid })).toBe('cover');
  });

  it('starts a downloaded game with its hub tile cover, asking again only for a better one', async () => {
    let fetched = 0, scraped = 0;
    const http = { get: async () => { throw new Error('unused'); }, getBytes: async () => { fetched++; return { status: 200, type: 'image/png', bytes: Uint8Array.of(7) }; } } as HttpClient;
    const site: GuideProvider = { ...provider, fetchArtUrl: async () => { scraped++; return 'https://site/cover.png'; } };
    const svc = new ContentService([site], new MemoryGuideStore(), { http });
    const cover = await svc.hubCover(ref('1', 'ct', 'Chrono Trigger'));
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    expect((await svc.libraryGames())[0]!.art!.image).toEqual(cover);
    expect([scraped, fetched]).toEqual([1, 1]);
  });

  it('shows the art of a saved game on its hub guides, whatever it came from', async () => {
    const http = { get: async () => { throw new Error('unused'); }, getBytes: async () => ({ status: 200, type: 'image/png', bytes: Uint8Array.of(7) }) } as HttpClient;
    let scraped = 0;
    const site: GuideProvider = { ...provider, fetchArtUrl: async () => { scraped++; return 'https://site/cover.png'; } };
    const svc = new ContentService([site], new MemoryGuideStore(), { http });
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    const saved = (await svc.libraryGames())[0]!.art!.image;
    expect(await svc.keptHubCover(ref('2', 'ct', 'Chrono Trigger'))).toEqual(saved);
    expect(await svc.hubCover(ref('2', 'ct', 'Chrono Trigger'))).toEqual(saved);
    expect(scraped).toBe(1);
  });
});

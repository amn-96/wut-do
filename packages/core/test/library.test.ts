import { describe, expect, it } from 'vitest';
import { ContentService, MemoryGameStore, MemoryGuideStore, type GuideProvider, type GuideRef, type HttpClient, type LegacyData, resumeGuide, gamesFromLegacy, mergeGame, parseBackup, serializeBackup } from '../src';

const ref = (id: string, gameId: string, gameTitle: string): GuideRef => ({ provider: 'neoseeker', id, gameId, gameTitle, title: `Guide ${id}`, format: 'txt', url: `https://x/${id}` });
const provider: GuideProvider = {
  id: 'neoseeker', name: 'Fake',
  async searchGames() { return []; },
  async listGuides() { return []; },
  async fetchGuide(g) { return { kind: 'txt', text: `text of ${g.id}` }; },
};
const newService = (t = 1000) => {
  let now = t;
  const games = new MemoryGameStore(), guides = new MemoryGuideStore();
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
    expect(Object.keys(JSON.parse(text)).sort()).toEqual(['exportedAt', 'format', 'games', 'version']);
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
    expect(() => parseBackup('{"hello":1}')).toThrow('Not a Guide Shelf backup');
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

  it('mergeGame fills blanks from the import but keeps local title and art', () => {
    const base = { sources: [], meta: {}, guides: [], pinned: false, finished: false };
    const merged = mergeGame({ ...base, key: 'k', title: 'Mine' }, { ...base, key: 'k', title: 'Theirs', platform: 'SNES', art: { url: 'u' } });
    expect(merged).toMatchObject({ title: 'Mine', platform: 'SNES', art: { url: 'u' } });
  });
});

describe('game art', () => {
  const png = Uint8Array.of(137, 80, 78, 71);
  const setup = (artUrl: () => Promise<string | undefined>) => {
    const calls = { art: 0, bytes: 0 };
    const withArt: GuideProvider = { ...provider, async fetchArtUrl() { calls.art++; return artUrl(); } };
    const http: HttpClient = { async get() { throw new Error('unused'); }, async getBytes() { calls.bytes++; return { status: 200, type: 'image/png; charset=x', bytes: png }; } };
    const games = new MemoryGameStore();
    return { svc: new ContentService([withArt], new MemoryGuideStore(), { games, http }), calls };
  };

  it('is scraped and saved with the record when a game is first saved, once', async () => {
    const { svc, calls } = setup(async () => 'https://x/box.png');
    await svc.getGuide(ref('1', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    await svc.getGuide(ref('2', 'ct', 'Chrono Trigger'));
    await svc.ensureArt('neoseeker:ct');
    const [game] = await svc.libraryGames();
    expect(game!.art).toEqual({ url: 'https://x/box.png', image: { type: 'image/png', bytes: png } });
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
    await svc.removeGame('neoseeker:ct');
    expect(await svc.libraryGames()).toEqual([]);
    expect(await svc.isSaved(ref('1', 'ct', 'x'))).toBe(false);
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


import { describe, expect, it } from 'vitest';
import { libretroArt } from '../src/content/boxart';
import { type BoxArtEntry, plainTitle } from '../src/content/boxartName';
import { MemoryRecordStore, type GameRecord } from '../src/content/game';
import { ContentService, type CoverArtSource } from '../src/content/service';
import { MemoryGuideStore } from '../src/content/store';
import type { ByteHttpClient, GuideProvider } from '../src/types';

const INDEXES: Record<string, BoxArtEntry[]> = {
  gba: ['Pokemon - Emerald Version (USA, Europe)', 'Castlevania - Aria of Sorrow (USA)', 'Metroid Fusion (USA)', 'Metroid Fusion - Special Edition (USA)', 'Wario Land 4 (Japan)', 'Wario Land 4 Advance (USA)', 'Tom _ Jerry - The Magic Ring (USA)', ['Ah Nanjarin (Japan)', 'Annanjarin (Japan)'], 'Annanjarin (Japan)'],
  psx: ['Resident Evil (USA)', 'Resident Evil 2 (USA) (Disc 1)', 'Resident Evil 3 - Nemesis (USA)'],
  ngc: ['Hall of Fame (USA)'],
  snes: ['Final Fantasy III (USA)', 'Final Fantasy VI (Japan)'],
  wiiu: ['Bayonetta 2 (USA)'],
};

const image: ByteHttpClient = {
  get: async () => { throw new Error('unused'); },
  getBytes: async (url) => ({ status: 200, type: 'image/png', bytes: new TextEncoder().encode(url) }),
};
const loaded: string[] = [];
const libretro = libretroArt(async (slug) => { loaded.push(slug); return INDEXES[slug] ?? []; }, image);

const find = async (title: string, platform?: string) => {
  const url = await libretro.find({ title, platform } as GameRecord);
  return url && decodeURIComponent(url.split('/Named_Boxarts/')[1]!).replace(/\.png$/, '');
};

describe('libretro box art matching', () => {
  it('finds a title written the short way, and builds the image URL', async () => {
    expect(await find('Pokemon Emerald', 'GBA')).toBe('Pokemon - Emerald Version (USA, Europe)');
    expect(await libretro.find({ title: 'Metroid Fusion', platform: 'Game Boy Advance' } as GameRecord))
      .toBe('https://raw.githubusercontent.com/libretro-thumbnails/Nintendo_-_Game_Boy_Advance/HEAD/Named_Boxarts/Metroid%20Fusion%20(USA).png');
  });
  it('never takes another number in a series', async () => {
    expect(await find('Resident Evil 4', 'PS1')).toBeUndefined();
    expect(await find('Resident Evil II', 'PS1')).toBe('Resident Evil 2 (USA) (Disc 1)');
    expect(await find('Resident Evil', 'PS1')).toBe('Resident Evil (USA)');
  });
  it('takes only the exact title for a one-word name', async () => {
    expect(await find('Castlevania', 'GBA')).toBeUndefined();
    expect(await find('Annanjarin', 'GBA')).toBe('Annanjarin (Japan)');
  });
  it('allows a typo in a long word but not in a short one', async () => {
    expect(await find('Castlevania: Aria of Sorow', 'GBA')).toBeUndefined();
    expect(await find('Castelvania: Aria of Sorrow', 'GBA')).toBe('Castlevania - Aria of Sorrow (USA)');
    expect(await find('Halo', 'GameCube')).toBeUndefined();
  });
  it('prefers the exact title, then a western release over a Japanese one', async () => {
    expect(await find('Metroid Fusion', 'GBA')).toBe('Metroid Fusion (USA)');
    expect(await find('Wario Land', 'GBA')).toBeUndefined();
    expect(await find('Wario 4', 'GBA')).toBe('Wario Land 4 Advance (USA)');
  });
  it('reads & in a title and follows a linked title to its file', async () => {
    expect(await find('Tom & Jerry: The Magic Ring', 'GBA')).toBe('Tom _ Jerry - The Magic Ring (USA)');
    expect(await find('Ah Nanjarin', 'GBA')).toBe('Annanjarin (Japan)');
    expect(plainTitle('007_ Quantum of Solace (Europe)')).toBe('007 quantum of solace');
  });
  it('files SNES Final Fantasy VI under its US number', async () => {
    expect(await find('Final Fantasy VI', 'SNES')).toBe('Final Fantasy III (USA)');
  });
  it('tries each listed platform, and loads nothing for one without an index or a game without a platform', async () => {
    expect(await find('Bayonetta 2', 'Switch, Wii U')).toBe('Bayonetta 2 (USA)');
    const before = loaded.length;
    expect(await find('Bayonetta 2', 'PC')).toBeUndefined();
    expect(await find('Bayonetta 2')).toBeUndefined();
    expect(loaded.length).toBe(before);
    expect(new Set(loaded).size).toBe(loaded.length);
  });
});

describe('libretro in the art order', () => {
  const site: GuideProvider = {
    id: 'gamefaqs', name: 'g', searchGames: async () => [], listGuides: async () => [],
    fetchGuide: async () => ({ kind: 'txt', text: 'x' }), fetchArtUrl: async () => 'https://site/scraped.png',
  };
  const source = (url?: string): CoverArtSource & { asked: number } => {
    const art = { asked: 0, http: image, find: async () => { art.asked++; return url; } };
    return art;
  };
  /** A library that outlives the service, so each call is a new app start. */
  const library = () => {
    const games = new MemoryRecordStore<GameRecord>();
    const store = new MemoryGuideStore();
    return async (coverArt?: CoverArtSource, libretroArt?: CoverArtSource, fallbackArt?: CoverArtSource) => {
      const service = new ContentService([site], store, { games, http: image, coverArt, libretroArt, fallbackArt });
      await service.getGuide({ provider: 'gamefaqs', id: '1', gameId: '1', title: 't', format: 'txt', url: '' });
      await service.ensureArt('gamefaqs:1');
      const [game] = await service.libraryGames();
      return { art: game!.art!, wants: service.wantsArt(game!) };
    };
  };

  it('falls through to the next source on a miss', async () => {
    expect((await library()(source(), source(), source('ra'))).art.url).toBe('ra');
    expect((await library()(source(), source())).art.url).toBe('https://site/scraped.png');
  });
  it('replaces scraped or RetroAchievements art once, and is not fetched again', async () => {
    for (const earlier of [undefined, source('ra')]) {
      const start = library();
      await start(undefined, undefined, earlier);
      expect((await start(undefined, source('box'), earlier)).art).toMatchObject({ url: 'box', source: 'libretro' });
      const again = source('box');
      expect((await start(undefined, again, earlier)).wants).toBe(false);
      expect(again.asked).toBe(0);
    }
  });
  it('skips sources that are turned off, and asks them once turned on again', async () => {
    const romm = source('romm'), box = source('box');
    const service = new ContentService([site], new MemoryGuideStore(), { http: image, coverArt: romm, libretroArt: box });
    service.setArtOff(['romm', 'libretro', 'sites']);
    await service.getGuide({ provider: 'gamefaqs', id: '1', gameId: '1', title: 't', format: 'txt', url: '' });
    const artAfter = async () => { await service.ensureArt('gamefaqs:1'); return (await service.libraryGames())[0]!.art?.url; };
    expect(await artAfter()).toBeUndefined();
    expect(romm.asked + box.asked).toBe(0);
    service.setArtOff(['romm']);
    expect(await artAfter()).toBe('box');
    service.setArtOff([]);
    expect(await artAfter()).toBe('romm');
  });
  it('never replaces RomM art, and RomM replaces it', async () => {
    const start = library();
    expect((await start(source(), source('box'))).art.source).toBe('libretro');
    expect((await start(source('romm'), source('box'))).art).toMatchObject({ url: 'romm', source: 'cover' });
    const later = source('box');
    expect((await start(source(), later)).art.url).toBe('romm');
    expect(later.asked).toBe(0);
  });
});

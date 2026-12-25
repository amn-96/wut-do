import { expect, test } from 'vitest';
import { ContentService } from '../src/content/service';
import { RetroAchievementsClient, matchRaGame, raConsoles } from '../src/providers/retroachievements';
import { parseConsolePage } from '../src/providers/retroachievements/guides';

const client = (status: number, body: unknown) => new RetroAchievementsClient({ get: async (url) => ({ status, url, text: JSON.stringify(body) }) }, { username: 'me', apiKey: 'k' });

test('site platform labels resolve to RA consoles', () => {
  expect(raConsoles('SNES').map((c) => c.id)).toEqual([3]);
  expect(raConsoles('PlayStation, PSP').map((c) => c.id)).toEqual([12, 41]);
  expect(raConsoles(undefined)).toEqual([]);
});

test('a title matches only when exactly one game has that name', () => {
  const games = [
    { id: 1, title: 'Legend of Zelda, The: A Link to the Past' },
    { id: 2, title: '~Hack~ Legend of Zelda, The: A Link to the Past Redux' },
    { id: 3, title: 'Pokémon Emerald Version | Pocket Monsters: Emerald' },
    { id: 4, title: 'Tetris' }, { id: 5, title: 'Tetris' },
  ];
  expect(matchRaGame(games, 'The Legend of Zelda: A Link to the Past')?.id).toBe(1);
  expect(matchRaGame(games, 'Pokemon Emerald Version')?.id).toBe(3);
  expect(matchRaGame(games, 'Tetris')).toBeUndefined();
});

test('progress comes back in display order, with locked badges for unearned achievements', async () => {
  const progress = await client(200, {
    Title: 'Game', ConsoleName: 'SNES', ImageIcon: '/i.png', NumAchievements: 2, NumAwardedToUser: 1,
    Achievements: {
      7: { ID: 7, Title: 'Second', Description: 'd', Points: 5, DisplayOrder: 2, BadgeName: '222', type: 'missable' },
      9: { ID: 9, Title: 'First', Description: 'd', Points: 10, DisplayOrder: 1, BadgeName: '111', DateEarned: '2026-01-02 03:04:05' },
    },
  }).gameProgress(42);
  expect(progress.achievements.map((a) => [a.title, a.earned, a.badgeUrl.split('/').pop()])).toEqual([['First', true, '111.png'], ['Second', false, '222_lock.png']]);
});

test('a rejected key says so', async () => {
  await expect(client(401, {}).checkLogin()).rejects.toThrow(/invalid username or API key/);
});

test('wiki console tables give each guide its RA game id and page URL', () => {
  const rows = parseConsolePage(`|Game|Guide|RA Page|
|:--|:--|:--|
|Final Fantasy: Mystic Quest|[[m]](Final-Fantasy:-Mystic-Quest)|[909](https://retroachievements.org/game/909)
|SOS \\| Septentrion|[Full](https://github.com/RetroAchievements/guides/wiki/SOS-(SNES))|[1144](https://retroachievements.org/game/1144)|`, 'SNES');
  expect(rows.map((g) => [g.raId, g.title, g.kind, g.url.split('/wiki/')[1]])).toEqual([
    ['909', 'Final Fantasy: Mystic Quest', 'Missable achievements', 'Final-Fantasy:-Mystic-Quest'],
    ['1144', 'SOS | Septentrion', 'Full guide', 'SOS-(SNES)'],
  ]);
});

test('cover art comes from RomM first, then the RA box art', async () => {
  const image = { get: async () => { throw new Error('unused'); }, getBytes: async (url: string) => ({ status: 200, type: 'image/png', bytes: new TextEncoder().encode(url) }) };
  const guide = { id: 'r', name: 'r', searchGames: async () => [], listGuides: async () => [], fetchGuide: async () => ({ kind: 'txt' as const, text: 'x' }) };
  const artFor = async (rommUrl: string | undefined) => {
    const service = new ContentService([{ ...guide, id: 'retroachievements' }], undefined, {
      http: image,
      coverArt: { find: async () => rommUrl, http: image },
      fallbackArt: { find: async () => 'ra-art', http: image },
    });
    await service.getGuide({ provider: 'retroachievements', id: '1', gameId: '1', title: 't', format: 'txt', url: '' });
    await service.ensureArt('retroachievements:1');
    return (await service.libraryGames())[0]!.art?.url;
  };
  expect(await artFor('romm-art')).toBe('romm-art');
  expect(await artFor(undefined)).toBe('ra-art');
});

test('a set guide fetched from another game is filed under that game', async () => {
  const site = (id: 'gamefaqs' | 'retroachievements') => ({ id, name: id, searchGames: async () => [], listGuides: async () => [], fetchGuide: async () => ({ kind: 'txt' as const, text: 'x' }) });
  const service = new ContentService([site('gamefaqs'), site('retroachievements')]);
  const ref = { id: '1', gameId: '1', title: 't', format: 'txt' as const, url: '' };
  await service.getGuide({ ...ref, provider: 'gamefaqs' });
  await service.enqueue({ ...ref, provider: 'retroachievements' }, { libraryKey: 'gamefaqs:1' });
  expect((await service.libraryGames()).map((g) => [g.key, g.guides.length])).toEqual([['gamefaqs:1', 2]]);
});

test('a Zelda Dungeon game, with no platform or series name, still finds its RA game', async () => {
  const ra = client(200, [{ ID: 355, Title: 'Legend of Zelda, The: A Link to the Past' }]);
  ra.gamesForConsole = async (id) => (id === 3 ? [{ id: 355, title: 'Legend of Zelda, The: A Link to the Past' }] : []);
  expect(await ra.findGameId({ title: 'A Link to the Past', sources: [{ provider: 'zeldadungeon', gameId: 'x' }] })).toBe(355);
});

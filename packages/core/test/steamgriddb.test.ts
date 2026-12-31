import { describe, expect, it } from 'vitest';
import { SteamGridDbClient } from '../src/providers/steamgriddb';

const API = 'https://www.steamgriddb.com/api/v2';
const PORTRAIT = '?dimensions=600x900&types=static&styles=alternate,white_logo,material';
const client = (answers: Record<string, unknown[]>, status = 200) => {
  const asked: string[] = [];
  return {
    asked,
    sgdb: new SteamGridDbClient({
      get: async (url, opts) => {
        expect(opts?.headers).toEqual({ authorization: 'Bearer k' });
        const path = url.slice(API.length);
        asked.push(path);
        return { url, status: answers[path] ? status : 404, text: JSON.stringify({ success: true, data: answers[path] }) };
      },
    }, 'k'),
  };
};

describe('SteamGridDB covers', () => {
  it('looks a Steam game up by app id', async () => {
    const { sgdb, asked } = client({ [`/grids/steam/1244090${PORTRAIT}`]: [{ url: 'top' }, { url: 'second' }] });
    expect(await sgdb.coverUrl({ title: 'Sea of Stars: Sunset Edition', sources: [{ provider: 'steam', gameId: '1244090' }] })).toBe('top');
    expect(asked).toHaveLength(1);
  });

  it('prefers an English grid, and takes another language over nothing', async () => {
    const steam = { title: 'Game', sources: [{ provider: 'steam' as const, gameId: '1' }] };
    const grids = (...languages: string[]) => client({ [`/grids/steam/1${PORTRAIT}`]: languages.map((language) => ({ url: language, language })) }).sgdb.coverUrl(steam);
    expect(await grids('ja', 'en')).toBe('en');
    expect(await grids('ja', 'ko')).toBe('ja');
  });

  it('otherwise takes an exact name, else the first longer one listed, and nothing for an unrelated hit', async () => {
    const answers = {
      '/search/autocomplete/Chrono%20Trigger': [{ id: 1, name: 'Chrono Trigger: Crimson Echoes' }, { id: 2, name: 'Chrono Trigger' }],
      '/search/autocomplete/Pok%C3%A9mon%20Platinum': [{ id: 4, name: 'Pokémon Platinum Version' }, { id: 5, name: 'Pokémon Platinum Redux' }],
      [`/grids/game/4${PORTRAIT}`]: [{ url: 'platinum' }],
      [`/grids/game/2${PORTRAIT}`]: [{ url: 'ct' }],
      '/search/autocomplete/Halo': [{ id: 3, name: 'Hall of Fame' }],
    };
    expect(await client(answers).sgdb.coverUrl({ title: 'Chrono Trigger', sources: [] })).toBe('ct');
    expect(await client(answers).sgdb.coverUrl({ title: 'Pokémon Platinum', sources: [] })).toBe('platinum');
    expect(await client(answers).sgdb.coverUrl({ title: 'Halo', sources: [] })).toBeUndefined();
  });

  it('takes a name ending in the title over a bundle listed first', async () => {
    const answers = {
      '/search/autocomplete/A%20Link%20to%20the%20Past': [{ id: 1, name: 'The Legend of Zelda: A Link to the Past & Four Swords' }, { id: 2, name: 'The Legend of Zelda: A Link to the Past' }],
      [`/grids/game/2${PORTRAIT}`]: [{ url: 'lttp' }],
    };
    expect(await client(answers).sgdb.coverUrl({ title: 'A Link to the Past', sources: [] })).toBe('lttp');
  });

  it('matches names written without accents or apostrophes', async () => {
    const answers = {
      '/search/autocomplete/Pokemon%20Links': [{ id: 6, name: "Pokémon Link's" }],
      [`/grids/game/6${PORTRAIT}`]: [{ url: 'plain' }],
    };
    expect(await client(answers).sgdb.coverUrl({ title: 'Pokemon Links', sources: [] })).toBe('plain');
  });

  it('reports a rejected key', async () => {
    await expect(client({ '/search/autocomplete/zelda': [] }, 401).sgdb.checkKey()).rejects.toThrow('rejected the API key');
  });
});

import { describe, expect, it, vi } from 'vitest';
import { type RommRequest, RommClient, normalizeRommName } from '../src';

const rom = (id: number, name: string, platform = 'SNES', slug = platform.toLowerCase()) => ({
  id, name, fs_name_no_tags: name, platform_display_name: platform, platform_slug: slug,
  path_cover_small: `/assets/romm/resources/roms/1/${id}/cover/small.png?ts=2026-12-12 22:11:08`, path_cover_large: null,
});

/** A fake RomM: answers by path, records every request. */
function fake(routes: Record<string, (req: RommRequest) => { status?: number; json: unknown }>) {
  const seen: RommRequest[] = [];
  const client = new RommClient(async (req) => {
    seen.push(req);
    const route = routes[new URL(req.url).pathname]!(req);
    return { status: route.status ?? 200, json: route.json };
  }, 'https://romm.lan/', 'tok');
  return { client, seen };
}

describe('RomM client', () => {
  it('gives up on a library search that is not answered within 5 s', async () => {
    vi.useFakeTimers();
    const client = new RommClient(() => new Promise(() => {}), 'https://romm.lan', 'tok');
    const failed = expect(client.searchRoms('Hades')).rejects.toThrow('RomM did not answer');
    await vi.advanceTimersByTimeAsync(5000);
    await failed;
    vi.useRealTimers();
  });

  it('normalizes names for matching', () => {
    expect(normalizeRommName('The Legend of Zelda: A Link to the Past')).toBe(normalizeRommName('Legend of Zelda - Link to the Past'));
    expect(normalizeRommName('Mario & Luigi')).toBe('mario and luigi');
  });

  it('prefers the shortest name containing the title over the first search hit, else takes the first hit', async () => {
    const { client, seen } = fake({ '/api/roms': (req) => ({
      json: { items: new URL(req.url).searchParams.get('search_term') === 'Chrono'
        ? [rom(2, 'Chrono Cross', 'PS1')]
        : [rom(4, 'The Legend of Zelda: A Link Between Worlds', '3DS'), rom(1, 'The Legend of Zelda: A Link to the Past & Four Swords', 'GBA'), rom(3, 'The Legend of Zelda: A Link to the Past')] },
    }) });
    expect(await client.findRom('Legend of Zelda: A Link to the Past')).toMatchObject({ id: 3, name: 'The Legend of Zelda: A Link to the Past' });
    expect(await client.findRom('A Link to the Past')).toMatchObject({ id: 3 });
    expect(await client.findRom('Chrono')).toMatchObject({ id: 2 });
    expect(seen[0]!.headers).toEqual({ authorization: 'Bearer tok' });
  });

  it('finds a title written without accents or apostrophes, which RomM\'s literal search misses', async () => {
    const library = [rom(1, 'Pokémon - Emerald Version'), rom(2, "Link's Awakening"), rom(3, 'Pokémon - Platinum Version')];
    const { client, seen } = fake({ '/api/roms': () => {
      const term = new URL(seen.at(-1)!.url).searchParams.get('search_term')!.toLowerCase();
      return { json: { items: library.filter((r) => r.name.toLowerCase().includes(term)) } };
    } });
    expect(await client.findRom('Pokemon Platinum')).toMatchObject({ id: 3 });
    expect(await client.findRom('Links Awakening')).toMatchObject({ id: 2 });
    expect(await client.findRom('Pokemon Crystal')).toBeUndefined();
  });

  it('passes on the Steam app id RomM matched, and none when it has not', async () => {
    const { client } = fake({ '/api/roms': () => ({ json: { items: [{ ...rom(1, 'Hades', 'PC', 'win'), steam_id: 1145360 }, { ...rom(2, 'Hades'), steam_id: null }] } }) });
    expect((await client.searchRoms('Hades')).map((r) => r.steamId)).toEqual([1145360, undefined]);
  });

  it('owns a game only on its own platform, by exact name, and on any platform when the site label is unknown', async () => {
    const { client } = fake({ '/api/roms': () => ({ json: { items: [rom(1, 'The Legend of Zelda: A Link to the Past', 'SNES', 'snes'), rom(2, 'Chrono Trigger', 'DS', 'nds')] } }) });
    expect(await client.owns({ title: 'Legend of Zelda: A Link to the Past', platform: 'SNES' })).toBe(true);
    expect(await client.owns({ title: 'The Legend of Zelda: A Link to the Past', platform: 'Game Boy Advance' })).toBe(false);
    expect(await client.owns({ title: 'Chrono Trigger', platform: 'SNES' })).toBe(false);
    expect(await client.owns({ title: 'Chrono Trigger', platform: 'Switch, DS' })).toBe(true);
    expect(await client.owns({ title: 'Chrono Trigger', platform: 'Amiga' })).toBe(true);
    expect(await client.owns({ title: 'Chrono' })).toBe(false);
  });

  it('searches the library by name with covers, asking for up to 40 games', async () => {
    const { client, seen } = fake({ '/api/roms': () => ({ json: { items: [rom(7, 'Chrono Trigger', 'SNES')] } }) });
    expect(await client.searchRoms('chrono')).toEqual([expect.objectContaining({ id: 7, name: 'Chrono Trigger', platform: 'SNES', platformSlug: 'snes', coverSmallUrl: expect.stringContaining('/cover/small.png') })]);
    expect(new URL(seen[0]!.url).searchParams.get('limit')).toBe('40');
  });

  it('lists non-empty platforms and collections with public asset URLs, and pages roms by scope', async () => {
    const { client, seen } = fake({
      '/api/platforms': () => ({ json: [{ id: 2, slug: 'snes', display_name: 'SNES', rom_count: 5 }, { id: 1, slug: 'gb', display_name: 'Game Boy', rom_count: 0 }] }),
      '/api/collections': () => ({ json: [{ id: 4, name: 'Hard', rom_count: 3, path_cover_small: null, path_covers_small: ['/assets/x/small.png?ts=a b'] }, { id: 2, name: '', rom_count: 0, path_cover_small: null, path_covers_small: [] }] }),
      '/api/collections/smart': () => ({ json: [{ id: 9, name: 'Unplayed', rom_count: 7, path_cover_small: null, path_covers_small: [] }] }),
      '/api/roms': () => ({ json: { items: [rom(1, 'Chrono Trigger')], total: 61 } }),
    });
    expect(await client.platforms()).toEqual([{ id: 2, name: 'SNES', romCount: 5, logoUrl: 'https://romm.lan/assets/platforms/snes.svg' }]);
    expect(await client.collections()).toEqual([
      { id: 4, name: 'Hard', romCount: 3, smart: false, coverUrl: 'https://romm.lan/assets/x/small.png?ts=a%20b' },
      { id: 9, name: 'Unplayed', romCount: 7, smart: true, coverUrl: undefined },
    ]);
    const page = await client.roms({ collectionId: 9, smart: true }, 60);
    expect(page).toMatchObject({ total: 61, items: [{ name: 'Chrono Trigger', coverSmallUrl: 'https://romm.lan/assets/romm/resources/roms/1/1/cover/small.png?ts=2026-12-12%2022:11:08' }] });
    const params = new URL(seen.at(-1)!.url).searchParams;
    expect([params.get('smart_collection_id'), params.get('offset'), params.get('collection_id')]).toEqual(['9', '60', null]);
  });

  it('redeems a pairing code typed with a dash and lowercase', async () => {
    const { client, seen } = fake({ '/api/client-tokens/exchange': () => ({ json: { raw_token: 'rmm_new' } }) });
    expect(await client.exchangePairCode(' 8y99-qs2z ')).toBe('rmm_new');
    expect(seen[0]).toMatchObject({ method: 'POST', url: 'https://romm.lan/api/client-tokens/exchange', body: { code: '8Y99QS2Z' } });
  });

  it('reports an expired pairing code with RomM\'s own message', async () => {
    const { client } = fake({ '/api/client-tokens/exchange': () => ({ status: 404, json: { detail: 'Invalid or expired pairing code' } }) });
    await expect(client.exchangePairCode('8Y99QS2Z')).rejects.toThrow('Invalid or expired pairing code');
  });

  it('reports a rejected key', async () => {
    const { client } = fake({ '/api/platforms': () => ({ status: 401, json: { detail: 'Not authenticated' } }) });
    await expect(client.platforms()).rejects.toThrow('rejected the API key');
  });

  it('reports a login page in front of RomM instead of crashing on it', async () => {
    const { client } = fake({ '/api/client-tokens/exchange': () => ({ json: undefined }) });
    await expect(client.exchangePairCode('8Y99QS2Z')).rejects.toThrow('answered with a web page');
  });
});

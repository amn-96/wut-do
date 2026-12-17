import { describe, expect, it } from 'vitest';
import { type RommRequest, RommClient, normalizeRommName } from '../src';

const rom = (id: number, name: string, platform = 'SNES') => ({
  id, name, fs_name_no_tags: name, platform_display_name: platform,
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

  it('pairs: pending polls give null, approval gives the token, denial throws', async () => {
    let answer: { status: number; json: unknown } = { status: 400, json: { detail: 'authorization_pending' } };
    const { client, seen } = fake({
      '/api/auth/device/init': () => ({ json: { device_code: 'dc', user_code: 'ABCD-1234', verification_path_complete: '/pair/device?user_code=ABCD-1234', interval: 5, expires_in: 600 } }),
      '/api/auth/device/token': () => answer,
    });
    expect(await client.startPairing({ id: 'dev-1', name: 'Duo', platform: 'android' })).toEqual({ deviceCode: 'dc', userCode: 'ABCD-1234', approveUrl: 'https://romm.lan/pair/device?user_code=ABCD-1234', intervalSec: 5, expiresInSec: 600 });
    expect(seen[0]).toMatchObject({ method: 'POST', body: { client_device_identifier: 'dev-1', requested_scopes: ['roms.read', 'platforms.read', 'collections.read'] } });
    expect(await client.pollPairing('dc')).toBeNull();
    answer = { status: 200, json: { access_token: 'rmm_new' } };
    expect(await client.pollPairing('dc')).toBe('rmm_new');
    answer = { status: 400, json: { detail: 'access_denied' } };
    await expect(client.pollPairing('dc')).rejects.toThrow('denied');
  });

  it('reports a rejected key', async () => {
    const { client } = fake({ '/api/platforms': () => ({ status: 401, json: { detail: 'Not authenticated' } }) });
    await expect(client.platforms()).rejects.toThrow('rejected the API key');
  });

  it('reports a login page in front of RomM instead of crashing on it', async () => {
    const { client } = fake({ '/api/auth/device/init': () => ({ json: undefined }) });
    await expect(client.startPairing({ id: 'd', name: 'Duo', platform: 'android' })).rejects.toThrow('answered with a web page');
  });
});

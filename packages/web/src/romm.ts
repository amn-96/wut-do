import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { type CoverArtSource, FetchHttpClient, RommClient, type RommTransport } from '@wutdo/core';
import { createDeviceHttp } from './deviceHttp';
import { type HubAddress, hosted, hubFetch } from './hubLink';
import type { Settings } from './settings';

const parse = (body: unknown) => {
  if (typeof body !== 'string') return body;
  try { return body ? JSON.parse(body) : undefined; } catch { return undefined; }
};

/** Native HTTP in the app: RomM sends no CORS headers, so a WebView fetch would be blocked. */
const transport: RommTransport = async ({ method, url, headers, body }) => {
  const res = await CapacitorHttp.request({ method, url, headers: body ? { ...headers, 'content-type': 'application/json' } : headers, data: body, responseType: 'json' });
  return { status: res.status, json: parse(res.data) };
};

export const rommClient = (url: string, token = '') => new RommClient(transport, url, token);

/**
 * RomM through the hub, which adds its own token. The web app loads covers through the hub too; the Android app loads them from
 * RomM itself, since an <img> cannot send the hub key.
 */
export const hubRommClient = (hub: HubAddress, rommUrl: string) => {
  const base = hosted ? '/api/v1/romm' : rommUrl;
  return new RommClient(async ({ url }) => {
    const res = await hubFetch(hub, `/romm${url.slice(base.length)}`);
    return { status: res.status, json: parse(await res.text()) };
  }, base);
};

export const rommConfigured = (s: Settings) => !!(s.romm.url && s.romm.token);

/** RomM cover art for home tiles: the best name match's large cover, fetched straight from RomM. */
export const rommCoverArt = (client: RommClient): CoverArtSource => ({
  find: async (game) => (await client.findRom(game.title))?.coverLargeUrl,
  http: Capacitor.isNativePlatform() ? createDeviceHttp() : new FetchHttpClient(),
});

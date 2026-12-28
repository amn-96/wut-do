import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { type CachedImage, type CoverArtSource, FetchHttpClient, RommClient, type RommTransport, cachedImage } from '@wutdo/core';
import { createDeviceHttp } from './deviceHttp';
import { type HubAddress, hubFetch } from './hubLink';
import { IndexedDbStateStore } from './idbStore';
import type { Settings } from './settings';
import { makeRowThumb } from './thumb';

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

const HUB_ROMM = '/api/v1/romm';
/** RomM through the hub, covers included, for the web app: a browser cannot call RomM itself. */
export const hubRommClient = (hub: HubAddress) => new RommClient(async ({ url }) => {
  const res = await hubFetch(hub, `/romm${url.slice(HUB_ROMM.length)}`);
  return { status: res.status, json: parse(await res.text()) };
}, HUB_ROMM);

export const rommConfigured = (s: Settings) => !!(s.romm.url && s.romm.token);

const assetHttp = (requestLog?: (line: string) => void) => (Capacitor.isNativePlatform() ? createDeviceHttp(requestLog) : new FetchHttpClient());

const thumbs = new IndexedDbStateStore<CachedImage>('thumb:');
/** A list row's art (platform logo, collection or game cover), kept on the device at the size shown. Not logged: a library's worth would push everything else out of the log. */
export const rommThumb = (key: string, url: string, fit: 'cover' | 'contain' = 'cover') =>
  cachedImage(thumbs, assetHttp(() => {}), key, url, (image) => makeRowThumb(image, fit));

/** RomM cover art for home tiles: the best name match's large cover, fetched straight from RomM. */
export const rommCoverArt = (client: RommClient): CoverArtSource => ({
  find: async (game) => (await client.findRom(game.title))?.coverLargeUrl,
  http: assetHttp(),
});

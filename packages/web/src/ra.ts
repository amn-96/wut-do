import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { type CoverArtSource, FetchHttpClient, type HttpClient, RetroAchievementsClient } from '@wutdo/core';
import { publicHttp } from './boxart';
import { type HubAddress, hubFetch } from './hubLink';
import type { Settings } from './settings';

/** Not `createDeviceHttp`: its errors and log carry the URL, and RetroAchievements takes the API key in the query string. */
export const directHttp: HttpClient = Capacitor.isNativePlatform()
  ? {
    get: async (url, opts) => {
      const res = await CapacitorHttp.get({ url, responseType: 'text', headers: opts?.headers });
      // the native layer parses a JSON reply whatever responseType asks for
      return { status: res.status, url: res.url, text: typeof res.data === 'string' ? res.data : JSON.stringify(res.data) };
    },
  }
  : new FetchHttpClient();

export const raClient = (ra: Settings['ra']) => new RetroAchievementsClient(directHttp, ra);

const RA_API = 'https://retroachievements.org/API';
/** RetroAchievements through the hub, which replaces the credentials with its own, for the web app. */
export const hubRaClient = (hub: HubAddress) => new RetroAchievementsClient({
  get: async (url) => {
    const res = await hubFetch(hub, `/ra${url.slice(RA_API.length)}`);
    return { status: res.status, url, text: await res.text() };
  },
}, { username: 'hub', apiKey: '' });

export const raConfigured = (s: Settings) => !!(s.ra.username && s.ra.apiKey);

/** Box art from RetroAchievements. */
export const raCoverArt = (client: RetroAchievementsClient): CoverArtSource => ({
  find: async (game) => {
    const gameId = await client.findGameId(game);
    return gameId ? client.boxArtUrl(gameId) : undefined;
  },
  http: publicHttp(),
});

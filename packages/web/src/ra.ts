import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { type CoverArtSource, FetchHttpClient, type HttpClient, RetroAchievementsClient } from '@wutdo/core';
import { createDeviceHttp } from './deviceHttp';
import type { Settings } from './settings';

/** Not `createDeviceHttp`: its errors and log carry the URL, and RetroAchievements takes the API key in the query string. */
const http: HttpClient = Capacitor.isNativePlatform()
  ? {
    get: async (url) => {
      const res = await CapacitorHttp.get({ url, responseType: 'text' });
      // the native layer parses a JSON reply whatever responseType asks for
      return { status: res.status, url: res.url, text: typeof res.data === 'string' ? res.data : JSON.stringify(res.data) };
    },
  }
  : new FetchHttpClient();

export const raClient = (ra: Settings['ra']) => new RetroAchievementsClient(http, ra);

export const raConfigured = (s: Settings) => !!(s.ra.username && s.ra.apiKey);

/** Box art for games RomM has no cover for. */
export const raCoverArt = (client: RetroAchievementsClient): CoverArtSource => ({
  find: async (game) => {
    const gameId = await client.findGameId(game);
    return gameId ? client.boxArtUrl(gameId) : undefined;
  },
  http: Capacitor.isNativePlatform() ? createDeviceHttp() : new FetchHttpClient(),
});

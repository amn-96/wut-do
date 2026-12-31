import { type CoverArtSource, SteamGridDbClient } from '@wutdo/core';
import { publicHttp } from './boxart';
import { type HubAddress, hubFetch } from './hubLink';
import { directHttp } from './ra';

export const steamGridDbClient = (apiKey: string) => new SteamGridDbClient(directHttp, apiKey);

const SGDB_API = 'https://www.steamgriddb.com/api/v2';
/** SteamGridDB through the hub, which adds its own key, for the web app. */
export const hubSteamGridDbClient = (hub: HubAddress) => new SteamGridDbClient({
  get: async (url) => {
    const res = await hubFetch(hub, `/sgdb${url.slice(SGDB_API.length)}`);
    return { status: res.status, url, text: await res.text() };
  },
}, '');

export const steamGridDbCoverArt = (client: SteamGridDbClient): CoverArtSource => ({ find: (game) => client.coverUrl(game), http: publicHttp() });

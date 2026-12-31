/**
 * SteamGridDB client: finds a game's portrait cover. The API sends no CORS headers, so the web app reaches it through the hub.
 */
import type { GameRecord } from '../../content/game';
import type { HttpClient } from '../../types';
import { normalizeRommName } from '../romm';

const API = 'https://www.steamgriddb.com/api/v2';
// The other styles are textless (no_logo) or blurred.
const PORTRAIT = 'dimensions=600x900&types=static&styles=alternate,white_logo,material';

export class SteamGridDbClient {
  constructor(private http: HttpClient, private apiKey: string) {}

  private async call<T>(path: string): Promise<T[]> {
    const res = await this.http.get(`${API}${path}`, { headers: { authorization: `Bearer ${this.apiKey}` } });
    if (res.status === 404) return [];
    if (res.status === 401) throw new Error('SteamGridDB rejected the API key');
    if (res.status >= 400) throw new Error(`SteamGridDB: HTTP ${res.status}`);
    return (JSON.parse(res.text) as { data: T[] }).data;
  }

  /** Rejects when the API key does not work. */
  async checkKey(): Promise<void> {
    await this.call('/search/autocomplete/zelda');
  }

  /** The first English grid listed, else the first of any language. */
  private async grid(of: string): Promise<string | undefined> {
    const grids = await this.call<{ url: string; language: string }>(`/grids/${of}?${PORTRAIT}`);
    return (grids.find((g) => g.language === 'en') ?? grids[0])?.url;
  }

  /** A portrait cover: by Steam app id for a game saved from Steam, else by name. */
  async coverUrl(game: Pick<GameRecord, 'title' | 'sources'>): Promise<string | undefined> {
    const appId = game.sources.find((source) => source.provider === 'steam')?.gameId;
    if (appId) {
      const url = await this.grid(`steam/${appId}`);
      if (url) return url;
    }
    const want = normalizeRommName(game.title);
    const found = await this.call<{ id: number; name: string }>(`/search/autocomplete/${encodeURIComponent(game.title)}`);
    const names = found.map((g) => ({ id: g.id, name: ` ${normalizeRommName(g.name)} ` }));
    // Guide sites drop series prefixes ("The Legend of Zelda:"), while bundles and spin-offs add words at the end.
    const match = names.find((g) => g.name === ` ${want} `) ?? names.find((g) => g.name.endsWith(` ${want} `)) ?? names.find((g) => g.name.includes(` ${want} `));
    return match && this.grid(`game/${match.id}`);
  }
}

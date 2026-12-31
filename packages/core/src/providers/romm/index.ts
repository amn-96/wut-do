/**
 * RomM (self-hosted game library) client: browse platforms/collections, match a game by name for cover art, redeem a pairing code.
 * Talks to RomM directly, never through the hub, so the RomM token stays on the device. RomM sends no CORS headers, so the
 * transport must be native HTTP (CapacitorHttp) in the app.
 */
import { rommSlugs } from './platforms';

export { rommSlugs };

export interface RommRequest { method: 'GET' | 'POST'; url: string; headers: Record<string, string>; body?: unknown }
/** `json` is the parsed body, or undefined when there was none. */
export type RommTransport = (req: RommRequest) => Promise<{ status: number; json: unknown }>;

export interface RommPlatform { id: number; name: string; romCount: number; logoUrl: string }
export interface RommCollection { id: number; name: string; romCount: number; smart: boolean; coverUrl?: string }
export interface RommRom { id: number; name: string; platform: string; platformSlug: string; coverSmallUrl?: string; coverLargeUrl?: string; /** Set by RomM's own Steam lookup, which covers PC games only. */ steamId?: number }
export type RommScope = { platformId: number } | { collectionId: number; smart: boolean };

/** An unreachable library must not hold up the guide sites. */
const SEARCH_TIMEOUT_MS = 5000;
const LIST_PARAMS = { with_char_index: 'false', with_rom_id_index: 'false', with_provider_metadata: 'false', order_by: 'name', order_dir: 'asc' };

/** Lowercase, `&` as "and", no accents, apostrophes, punctuation or articles: "The Legend of Zelda: A Link to the Past" = "legend of zelda link to past". */
export const normalizeRommName = (name: string) =>
  name.normalize('NFD').replace(/[\p{M}'’]/gu, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|an)\b/g, ' ').replace(/\s+/g, ' ').trim();

export class RommError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

interface RawRom { id: number; name: string | null; fs_name_no_tags: string; platform_display_name: string; platform_slug: string; path_cover_small: string | null; path_cover_large: string | null; steam_id?: number | null }
interface RawCollection { id: number; name: string; rom_count: number; path_cover_small: string | null; path_covers_small: string[] }

export class RommClient {
  readonly base: string;
  constructor(private send: RommTransport, base: string, private token = '') { this.base = base.replace(/\/+$/, ''); }

  private async call<T>(method: RommRequest['method'], path: string, params: Record<string, string | number> = {}, body?: unknown): Promise<T> {
    const qs = new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString();
    const res = await this.send({ method, url: `${this.base}${path}${qs ? `?${qs}` : ''}`, headers: this.token ? { authorization: `Bearer ${this.token}` } : {}, body });
    if (res.status === 401 || res.status === 403) throw new RommError('RomM rejected the API key', res.status);
    if (res.status >= 400) throw new RommError(`RomM: ${(res.json as { detail?: string } | undefined)?.detail ?? `HTTP ${res.status}`}`, res.status);
    if (res.json === undefined) throw new RommError(`${this.base} answered with a web page, not RomM's API. Is a login page (reverse-proxy auth) in front of it?`, res.status);
    return res.json as T;
  }

  /** Server assets (covers) are public, unlike the API. RomM's paths carry an unescaped `?ts=` with a space. */
  private asset = (path: string | null | undefined) => (path ? `${this.base}${encodeURI(path)}` : undefined);

  async platforms(): Promise<RommPlatform[]> {
    const raw = await this.call<Array<{ id: number; slug: string; display_name: string; rom_count: number }>>('GET', '/api/platforms');
    return raw.filter((p) => p.rom_count > 0).map((p) => ({ id: p.id, name: p.display_name, romCount: p.rom_count, logoUrl: `${this.base}/assets/platforms/${p.slug}.svg` }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** The user's own and public collections, then smart ones; empty ones are left out. */
  async collections(): Promise<RommCollection[]> {
    const [plain, smart] = await Promise.all([this.call<RawCollection[]>('GET', '/api/collections'), this.call<RawCollection[]>('GET', '/api/collections/smart')]);
    const map = (smart: boolean) => (c: RawCollection): RommCollection => ({ id: c.id, name: c.name, romCount: c.rom_count, smart, coverUrl: this.asset(c.path_cover_small ?? c.path_covers_small[0]) });
    return [...plain.map(map(false)), ...smart.map(map(true))].filter((c) => c.romCount > 0 && c.name.trim());
  }

  async roms(scope: RommScope, offset = 0, limit = 60): Promise<{ items: RommRom[]; total: number }> {
    const filter: Record<string, number> = 'platformId' in scope ? { platform_ids: scope.platformId } : { [scope.smart ? 'smart_collection_id' : 'collection_id']: scope.collectionId };
    const page = await this.call<{ items: RawRom[]; total: number }>('GET', '/api/roms', { ...LIST_PARAMS, ...filter, offset, limit });
    return { items: page.items.map(this.rom), total: page.total };
  }

  /**
   * RomM's search is not ranked by relevance and also matches alternative names, so the shortest name containing the whole
   * title wins ("A Link to the Past" = "The Legend of Zelda: A Link to the Past", not "...& Four Swords" or "A Link Between
   * Worlds"); with none, the first hit.
   *
   * RomM's search is literal ("Pokemon" does not find "Pokémon"), so when the title finds nothing its two longest words are
   * searched, and only a name containing the whole title is taken.
   */
  async findRom(title: string): Promise<RommRom | undefined> {
    const want = ` ${normalizeRommName(title)} `;
    const closest = (items: RawRom[]) => items
      .map((r) => ({ r, name: ` ${normalizeRommName(r.name ?? r.fs_name_no_tags)} ` }))
      .filter((n) => n.name.includes(want))
      .sort((x, y) => x.name.length - y.name.length)[0]?.r;
    const items = await this.search(title);
    let hit = closest(items) ?? items[0];
    if (!hit) {
      for (const word of title.split(/[^\p{L}\p{N}]+/u).sort((a, b) => b.length - a.length).slice(0, 2)) {
        hit = closest(await this.search(word, 100));
        if (hit) break;
      }
    }
    return hit && this.rom(hit);
  }

  /** Whether the library holds this game: the exact name, on a platform the site's label maps to (any platform when the label is unknown). */
  async owns(game: { title: string; platform?: string }): Promise<boolean> {
    const slugs = rommSlugs(game.platform);
    const want = normalizeRommName(game.title);
    return (await this.search(game.title)).some((r) => normalizeRommName(r.name ?? r.fs_name_no_tags) === want && (!slugs.length || slugs.includes(r.platform_slug)));
  }

  /** Library games matching the name, for the Add Game list. */
  async searchRoms(term: string): Promise<RommRom[]> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new RommError('RomM did not answer')), SEARCH_TIMEOUT_MS); });
    try {
      return (await Promise.race([this.search(term, 40), late])).map(this.rom);
    } finally { clearTimeout(timer); }
  }

  private search = async (term: string, limit = 20) => (await this.call<{ items: RawRom[] }>('GET', '/api/roms', { ...LIST_PARAMS, search_term: term, limit })).items;

  private rom = (r: RawRom): RommRom => ({ id: r.id, name: r.name ?? r.fs_name_no_tags, platform: r.platform_display_name, platformSlug: r.platform_slug, coverSmallUrl: this.asset(r.path_cover_small), coverLargeUrl: this.asset(r.path_cover_large), steamId: r.steam_id ?? undefined });

  /** Redeems the code from RomM's Settings > Client API Tokens > Pair device dialog. The token's scopes were chosen there. */
  async exchangePairCode(code: string): Promise<string> {
    return (await this.call<{ raw_token: string }>('POST', '/api/client-tokens/exchange', {}, { code: code.replace(/[-\s]/g, '').toUpperCase() })).raw_token;
  }
}

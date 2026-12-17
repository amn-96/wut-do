/**
 * RomM (self-hosted game library) client: browse platforms/collections, match a game by name for cover art, pair a device.
 * Talks to RomM directly, never through the hub, so the RomM token stays on the device. RomM sends no CORS headers, so the
 * transport must be native HTTP (CapacitorHttp) in the app.
 */

export interface RommRequest { method: 'GET' | 'POST'; url: string; headers: Record<string, string>; body?: unknown }
/** `json` is the parsed body, or undefined when there was none. */
export type RommTransport = (req: RommRequest) => Promise<{ status: number; json: unknown }>;

export interface RommPlatform { id: number; name: string; romCount: number; logoUrl: string }
export interface RommCollection { id: number; name: string; romCount: number; smart: boolean; coverUrl?: string }
export interface RommRom { id: number; name: string; platform: string; coverSmallUrl?: string; coverLargeUrl?: string }
export type RommScope = { platformId: number } | { collectionId: number; smart: boolean };

export interface RommPairing { deviceCode: string; userCode: string; approveUrl: string; intervalSec: number; expiresInSec: number }

/** Read-only: browsing and covers need nothing else. */
const PAIR_SCOPES = ['roms.read', 'platforms.read', 'collections.read'];

const LIST_PARAMS = { with_char_index: 'false', with_rom_id_index: 'false', with_provider_metadata: 'false', order_by: 'name', order_dir: 'asc' };

/** Lowercase, `&` as "and", no punctuation or articles: "The Legend of Zelda: A Link to the Past" = "legend of zelda link to past". */
export const normalizeRommName = (name: string) =>
  name.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').replace(/\b(the|a|an)\b/g, ' ').replace(/\s+/g, ' ').trim();

export class RommError extends Error {
  constructor(message: string, readonly status?: number) { super(message); }
}

interface RawRom { id: number; name: string | null; fs_name_no_tags: string; platform_display_name: string; path_cover_small: string | null; path_cover_large: string | null }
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
   */
  async findRom(title: string): Promise<RommRom | undefined> {
    const { items } = await this.call<{ items: RawRom[] }>('GET', '/api/roms', { ...LIST_PARAMS, search_term: title, limit: 20 });
    const want = ` ${normalizeRommName(title)} `;
    const named = items.map((r) => ({ r, name: ` ${normalizeRommName(r.name ?? r.fs_name_no_tags)} ` }));
    const hit = named.filter((n) => n.name.includes(want)).sort((x, y) => x.name.length - y.name.length)[0]?.r ?? items[0];
    return hit && this.rom(hit);
  }

  private rom = (r: RawRom): RommRom => ({ id: r.id, name: r.name ?? r.fs_name_no_tags, platform: r.platform_display_name, coverSmallUrl: this.asset(r.path_cover_small), coverLargeUrl: this.asset(r.path_cover_large) });

  /** Starts RomM's device pairing: the user approves `userCode` at `approveUrl` in the RomM web UI while `pollPairing` waits. */
  async startPairing(device: { id: string; name: string; platform: string }): Promise<RommPairing> {
    const res = await this.call<{ device_code: string; user_code: string; verification_path_complete: string; interval: number; expires_in: number }>('POST', '/api/auth/device/init', {}, {
      client_device_identifier: device.id, name: device.name, client: 'Game Guide Duo', platform: device.platform, requested_scopes: PAIR_SCOPES,
    });
    return { deviceCode: res.device_code, userCode: res.user_code, approveUrl: `${this.base}${res.verification_path_complete}`, intervalSec: res.interval, expiresInSec: res.expires_in };
  }

  /** The new token once approved, null while the user has not answered. Throws when denied or expired. */
  async pollPairing(deviceCode: string): Promise<string | null> {
    try {
      return (await this.call<{ access_token: string }>('POST', '/api/auth/device/token', {}, { device_code: deviceCode })).access_token;
    } catch (e) {
      if (!(e instanceof RommError) || e.status !== 400) throw e;
      if (/authorization_pending|slow_down/.test(e.message)) return null;
      throw new RommError(/access_denied/.test(e.message) ? 'Pairing was denied in RomM' : 'Pairing code expired; start again', 400);
    }
  }
}

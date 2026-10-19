import type { FetchGuideOptions, Game, GuideContent, GuideProvider, GuideRef, HttpClient, ProviderId } from '../types';
import { ProviderError } from '../types';
import { type AssetLimits, DEFAULT_ASSET_LIMITS, fetchAssets, imageUrls } from './assets';
import { type GuideStore, type LibraryEntry, MemoryGuideStore } from './store';

export const guideKey = (ref: Pick<GuideRef, 'provider' | 'id'>) => `${ref.provider}:${ref.id}`;

const byteLength = (c: GuideContent) =>
  (c.kind === 'txt' ? c.text.length : c.kind === 'html' ? c.html.length : c.kind === 'pages' ? c.pages.reduce((n, p) => n + p.html.length, 0) : 0) +
  Object.values(c.assets ?? {}).reduce((n, a) => n + a.bytes.length, 0);

export interface ContentServiceOptions {
  /** How long search/list results are reused before hitting the site again (sites rate-limit hard). */
  listTtlMs?: number;
  now?: () => number;
  /** Used to save guides' images for offline reading. Without `getBytes`, guides are saved text-only. */
  http?: HttpClient;
  assetLimits?: Partial<AssetLimits>;
}

/**
 * The single entry point a frontend uses. Providers (one folder per site) do the scraping; this layer adds the parts every
 * site shares: provider lookup, short-lived result caching, and the permanent download store behind the offline guide list.
 * Fetching a guide always saves it, so "cached" and "downloaded" are the same thing.
 */
export class ContentService {
  private lists = new Map<string, { at: number; value: unknown }>();
  private inflight = new Map<string, Promise<GuideContent>>();
  private ttl: number;
  private now: () => number;
  private http?: HttpClient;
  private limits: AssetLimits;

  constructor(private providers: GuideProvider[], private store: GuideStore = new MemoryGuideStore(), opts: ContentServiceOptions = {}) {
    this.ttl = opts.listTtlMs ?? 10 * 60_000;
    this.now = opts.now ?? Date.now;
    this.http = opts.http;
    this.limits = { ...DEFAULT_ASSET_LIMITS, ...opts.assetLimits };
  }

  sources(): Array<{ id: ProviderId; name: string }> {
    return this.providers.map((p) => ({ id: p.id, name: p.name }));
  }

  searchGames(provider: ProviderId, query: string): Promise<Game[]> {
    const q = query.trim();
    if (!q) return Promise.resolve([]);
    return this.memo(`search:${provider}:${q.toLowerCase()}`, () => this.provider(provider).searchGames(q));
  }

  listGuides(game: Game): Promise<GuideRef[]> {
    return this.memo(`guides:${game.provider}:${game.id}`, async () => {
      const refs = await this.provider(game.provider).listGuides(game);
      // Stable sort: scored guides first, best first; unscored ones (maps, providers without scores) keep the site order after them.
      const rank = (r: GuideRef) => r.score ?? -Infinity;
      return refs.map((r) => ({ ...r, gameTitle: r.gameTitle ?? game.title })).sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) > rank(a) ? 1 : -1));
    });
  }

  /** The best `n` guides by provider score (none when the provider exposes no ranking signal). Reuses the cached list. */
  async topGuides(game: Game, n = 3): Promise<GuideRef[]> {
    return (await this.listGuides(game)).filter((g) => g.score !== undefined).slice(0, n);
  }

  /** Returns the saved copy when there is one; otherwise fetches, saves, and returns it. `refresh` forces a re-fetch. */
  async getGuide(ref: GuideRef, opts: { refresh?: boolean } & FetchGuideOptions = {}): Promise<GuideContent> {
    const key = guideKey(ref);
    if (!opts.refresh) {
      const hit = await this.store.get(key);
      if (hit) return hit.content;
    }
    const pending = this.inflight.get(key) ?? this.download(ref, key, opts).finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return pending;
  }

  private async download(ref: GuideRef, key: string, opts: FetchGuideOptions): Promise<GuideContent> {
    const content = await this.provider(ref.provider).fetchGuide(ref, { onProgress: opts.onProgress });
    const urls = imageUrls(content);
    const http = this.http;
    if (urls.length && http?.getBytes) {
      content.assets = await fetchAssets({ getBytes: (u) => http.getBytes!(u) }, urls, this.limits, (d, t) => opts.onProgress?.(d, t, 'images'));
    }
    await this.store.put({ key, ref, content, savedAt: this.now(), bytes: byteLength(content) });
    return content;
  }

  // ---- offline guide list ----
  library(): Promise<LibraryEntry[]> { return this.store.list().then((l) => l.sort((a, b) => b.savedAt - a.savedAt)); }
  isSaved(ref: GuideRef): Promise<boolean> { return this.store.get(guideKey(ref)).then(Boolean); }
  removeSaved(key: string): Promise<void> { return this.store.remove(key); }
  async clearLibrary(): Promise<void> { for (const e of await this.store.list()) await this.store.remove(e.key); }
  async libraryBytes(): Promise<number> { return (await this.store.list()).reduce((n, e) => n + e.bytes, 0); }

  private provider(id: ProviderId): GuideProvider {
    const p = this.providers.find((x) => x.id === id);
    if (!p) throw new ProviderError(id, 'config', `no provider registered for ${id}`);
    return p;
  }

  private async memo<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const hit = this.lists.get(key);
    if (hit && this.now() - hit.at < this.ttl) return hit.value as T;
    const value = await fn();
    this.lists.set(key, { at: this.now(), value });
    return value;
  }
}

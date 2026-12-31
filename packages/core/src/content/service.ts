import type { ByteHttpClient, FetchGuideOptions, Game, GuideContent, GuidePage, GuideProvider, GuideRef, HttpClient, KnownIds, ProviderId, SavedAsset } from '../types';
import { ProviderError } from '../types';
import { type HubArchiveInfo, type HubArchiveSource, HubError, hubState } from '../hub';
import { PARSER_STAMPS } from '../providers/stamps';
import { packArchive, unpackArchive } from './archive';
import { type AssetLimits, DEFAULT_ASSET_LIMITS, fetchAssets, fetchGuideWithImages, imageUrls, sizeImages } from './assets';
import { type Backup, mergeGame } from './backup';
import type { RaGameProgress } from '../providers/retroachievements';
import { ART_SOURCES, type ArtSource, type Bookmark, type GameRecord, type GuideNotes, type LibraryGame, MemoryRecordStore, type RecordStore, type ReadingPosition, type SavedGuide, type SavedSearch, type SavedSummary, capAiEntries, gameKey, groupLibrary, newGame } from './game';
import type { EmbeddingStore } from './retrieval';
import { fetchImage } from './images';
import { type GuideStore, MemoryGuideStore } from './store';
import { GuideSync, type SyncRecord, type SyncSource, pickState } from './sync';
import { type ViewDoc, toViewDoc } from './view';

export const guideKey = (ref: Pick<GuideRef, 'provider' | 'id'>) => `${ref.provider}:${ref.id}`;

const missingPages = (c: GuideContent) => (c.kind === 'pages' ? c.pages.filter((p) => p.missing).length : 0);
const assetBytes = (assets: GuideContent['assets']) => Object.values(assets ?? {}).reduce((n, a) => n + a.bytes.length, 0);
/** The sizes kept on a saved guide's record. */
const sizes = (c: GuideContent) => {
  const imageBytes = assetBytes(c.assets);
  const textBytes = c.kind === 'txt' ? c.text.length : c.kind === 'html' ? c.html.length : c.kind === 'pages' ? c.pages.reduce((n, p) => n + p.html.length, 0) : 0;
  return { bytes: textBytes + imageBytes, imageBytes };
};
const jsonLength = (records: unknown[]) => records.reduce<number>((n, record) => n + JSON.stringify(record).length, 0);

/** Bytes per part of what is stored. `other` is sync records and hub covers, plus, for the whole library, what no part explains. */
export interface StorageUse { text: number; images: number; covers: number; progress: number; embeddings: number; other: number; /** On-device models, which only the Android app has. */ models?: number }
/** One guide's search data in one store; `remove` drops that alone. */
export interface SearchStore { game: LibraryGame; guide: SavedGuide; onDevice: boolean; bytes: number; remove: () => Promise<void> }

/** Pages and images come from scraping; the `hub-` phases from a hub archive (`done`/`total` are bytes while downloading, compressed bytes while unpacking). */
export type DownloadPhase = 'pages' | 'images' | 'hub-found' | 'hub-download' | 'hub-unpack';
/**
 * `fromHub`: look for the hub's archive even when `hubFirst` is off (the user picked the guide from the hub's list). With
 * `refresh`, the hub's archive replaces the saved copy instead of the site being scraped again.
 */
export type GuideOptions = {
  refresh?: boolean;
  fromHub?: boolean;
  /** The library game to file the guide under when it is not the site's own `gameKey`: a guide fetched from another game's screen. */
  libraryKey?: string;
  signal?: AbortSignal;
  /** `images`: the current page's images while they load (multi-page guides). */
  onProgress?: (done: number, total: number, phase?: DownloadPhase, images?: { done: number; total: number }) => void;
};

/** The user said no to downloading on-device after the hub could not be reached: ends the download without a failure to show. */
class HubDeclined extends Error {}

/** The download queue as the UI sees it. A new object each time it changes. */
export interface DownloadState {
  current?: { ref: GuideRef; done: number; total: number; phase?: DownloadPhase; images?: { done: number; total: number } };
  queued: GuideRef[];
  /** Downloads that failed since last retried; `enqueue` the ref again to retry. */
  failed: Array<{ ref: GuideRef; error: string; refresh?: boolean; fromHub?: boolean; libraryKey?: string }>;
}

export interface ContentServiceOptions {
  /** How long search/list results are reused before hitting the site again (sites rate-limit hard). */
  listTtlMs?: number;
  now?: () => number;
  /** Used to save guides' images for offline reading. Without `getBytes`, guides are saved text-only. */
  http?: HttpClient;
  assetLimits?: Partial<AssetLimits>;
  /** Game records: saved guides, reading state, bookmarks, pins. */
  games?: RecordStore<GameRecord>;
  /** Reading state of deleted guides, put back when the guide is downloaded again. */
  notes?: RecordStore<GuideNotes>;
  /** Preferred cover art (RomM): finds an image URL for the game, fetched with its own `http` (never the hub); tried before scraping and replaces scraped art. */
  coverArt?: CoverArtSource;
  /** Box art (libretro-thumbnails) for a game `coverArt` has none for; replaces art that did not come from `coverArt`. */
  libretroArt?: CoverArtSource;
  /** Art for a game the sources above have none for (RetroAchievements); tried before scraping a guide site, and both can still replace it. */
  /** Art sources are tried in `ART_SOURCES` order: `coverArt` (RomM), `steamGridArt`, `fallbackArt` (RetroAchievements), `libretroArt`. */
  steamGridArt?: CoverArtSource;
  fallbackArt?: CoverArtSource;
  /** The hub's guide archives: the hub's list, uploads, and `fromHub` downloads. */
  hub?: HubArchiveSource;
  /**
   * Fetching goes through the hub: a download first uses the hub's archive when it has one built by this parser code (not on
   * `refresh`), and a guide scraped instead is handed to the hub to archive from its cache.
   */
  hubFirst?: boolean;
  /** Asked when the hub cannot be reached during a download: true scrapes on-device instead, false ends the download. Unset, the download fails. */
  confirmHubFallback?: (reason: string) => Promise<boolean>;
  /** How long "Found on Hub" stays up before the download starts, so it can be read. */
  hubFoundHoldMs?: number;
  /** The hub's reading-state packages; without it nothing syncs. */
  sync?: SyncSource;
  /** What this device last synced, and which guides have sync off. Needed even while no hub is set up (see `GuideSync.forget`). */
  syncRecords?: RecordStore<SyncRecord>;
  /** Covers of hub guides that are not saved here, so they are searched for once and not on every start. */
  hubCovers?: RecordStore<HubCover>;
  /** Scales art down before it is saved; unset, it is saved as fetched. */
  shrinkArt?: (image: SavedAsset) => Promise<SavedAsset>;
  /** The last archive list of each hub, so its guides can be shown while it is out of reach. */
  hubLists?: RecordStore<HubList>;
  /** Vectors for guide search; a deleted guide takes its own along. */
  embeddings?: EmbeddingStore;
  /** The same, made by the on-device model: a guide can have both. */
  localEmbeddings?: EmbeddingStore;
  log?: (line: string) => void;
}

export interface HubCover {
  /** `gameKey` */
  key: string;
  image: SavedAsset;
  small?: boolean;
  /** Unset on covers an older version kept, which all came from RomM. */
  source?: ArtSource | 'other';
}
/** Stores art found for a game; false when the image cannot be fetched. */
type SaveArt = (url: string, http: ByteHttpClient | HttpClient, source?: ArtSource) => Promise<boolean>;
const coverSource = (cover: HubCover): ArtSource | undefined => (cover.source === 'other' ? undefined : cover.source ?? 'cover');
export interface HubList { /** The hub's address. */ key: string; infos: HubArchiveInfo[] }
export interface HubGuides { notSaved: GuideRef[]; saved: Set<string>; otherParser: number }

/** Where art can come from: `coverArt`, `libretroArt`, `fallbackArt` and the guide sites. */
export type ArtProvider = 'romm' | 'steamgriddb' | 'retroachievements' | 'libretro' | 'sites';
const PROVIDER_OF: Record<ArtSource, ArtProvider> = { cover: 'romm', steamgriddb: 'steamgriddb', retroachievements: 'retroachievements', libretro: 'libretro' };

export interface CoverArtSource {
  find(game: GameRecord): Promise<string | undefined>;
  http: ByteHttpClient;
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
  private gameStore: RecordStore<GameRecord>;
  private notes: RecordStore<GuideNotes>;
  private games?: Promise<Map<string, GameRecord>>;
  private artJobs = new Map<string, Promise<boolean>>();
  private artTail: Promise<unknown> = Promise.resolve();
  private artDone = new Set<string>();
  private artSources: Partial<Record<ArtProvider, CoverArtSource>>;
  private artOff: ArtProvider[] = [];
  private hub?: HubArchiveSource;
  private hubFirst: boolean;
  private confirmHubFallback?: (reason: string) => Promise<boolean>;
  private hubFoundHoldMs: number;
  private hubArt = new Map<string, Promise<SavedAsset | undefined>>();
  private hubCovers: RecordStore<HubCover>;
  private syncRecords: RecordStore<SyncRecord>;
  private hubLists: RecordStore<HubList>;
  private shrinkArt: (image: SavedAsset) => Promise<SavedAsset>;
  private keptCovers?: Promise<Map<string, HubCover>>;
  private downloadTail: Promise<unknown> = Promise.resolve();
  private downloadJobs = new Map<string, { done: Promise<void>; abort: AbortController }>();
  private downloadState: DownloadState = { queued: [], failed: [] };
  private listeners = new Set<() => void>();
  readonly sync: GuideSync;
  readonly embeddings?: EmbeddingStore;
  readonly localEmbeddings?: EmbeddingStore;

  constructor(private providers: GuideProvider[], private store: GuideStore = new MemoryGuideStore(), opts: ContentServiceOptions = {}) {
    this.ttl = opts.listTtlMs ?? 10 * 60_000;
    this.now = opts.now ?? Date.now;
    this.http = opts.http;
    this.limits = { ...DEFAULT_ASSET_LIMITS, ...opts.assetLimits };
    this.gameStore = opts.games ?? new MemoryRecordStore();
    this.notes = opts.notes ?? new MemoryRecordStore();
    this.artSources = { romm: opts.coverArt, libretro: opts.libretroArt, steamgriddb: opts.steamGridArt, retroachievements: opts.fallbackArt };
    this.hubCovers = opts.hubCovers ?? new MemoryRecordStore();
    this.hubLists = opts.hubLists ?? new MemoryRecordStore();
    this.shrinkArt = opts.shrinkArt ?? (async (image) => image);
    this.hub = opts.hub;
    this.syncRecords = opts.syncRecords ?? new MemoryRecordStore();
    this.embeddings = opts.embeddings;
    this.localEmbeddings = opts.localEmbeddings;
    this.hubFirst = !!opts.hubFirst;
    this.confirmHubFallback = opts.confirmHubFallback;
    this.hubFoundHoldMs = opts.hubFoundHoldMs ?? 400;
    this.sync = new GuideSync({ all: () => this.library(), get: (key) => this.savedGuide(key), edit: (key, fn) => this.updateGuide(key, fn) }, this.syncRecords, opts.sync, { now: this.now, log: opts.log });
  }

  get hasHub() { return !!this.hub; }

  sources(): Array<{ id: ProviderId; name: string }> {
    return this.providers.map((p) => ({ id: p.id, name: p.name }));
  }

  searchGames(provider: ProviderId, query: string, known: KnownIds = {}): Promise<Game[]> {
    const q = query.trim();
    if (!q) return Promise.resolve([]);
    return this.memo(`search:${provider}:${known.steam ?? ''}:${q.toLowerCase()}`, () => this.provider(provider).searchGames(q, known));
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

  /**
   * Returns the saved copy when there is one; otherwise fetches, saves, and returns it. `refresh` forces a re-fetch (re-download):
   * the saved copy is only replaced once the new one, images included, has fully arrived, so a failed re-download keeps it.
   */
  async getGuide(ref: GuideRef, opts: GuideOptions = {}): Promise<GuideContent> {
    const key = guideKey(ref);
    if (!opts.refresh) {
      const hit = await this.store.get(key);
      if (hit) return hit;
    }
    const pending = this.inflight.get(key) ?? this.download(ref, key, opts).finally(() => this.inflight.delete(key));
    this.inflight.set(key, pending);
    return pending;
  }

  /**
   * Queues a download and returns at once; downloads run one at a time, in order, so a pile of requests never hammers a
   * site. Queueing a guide that is already queued or downloading joins that job. A saved guide is not fetched again unless
   * `refresh`. The promise settles when the job ends and never rejects: failures are in `downloads().failed`.
   * The queue is in memory only.
   */
  enqueue(ref: GuideRef, opts: { refresh?: boolean; fromHub?: boolean; libraryKey?: string } = {}): Promise<void> {
    const key = guideKey(ref);
    let job = this.downloadJobs.get(key);
    if (!job) {
      const abort = new AbortController();
      this.setDownloads({ queued: [...this.downloadState.queued, ref], failed: this.downloadState.failed.filter((f) => guideKey(f.ref) !== key) });
      const done = this.downloadTail.then(() => this.runDownload(ref, key, opts, abort.signal));
      this.downloadTail = done;
      job = { done, abort };
      this.downloadJobs.set(key, job);
    }
    return job.done;
  }

  /** Drops a queued download, or stops the running one at its next page or image. Nothing partial is saved. */
  cancelDownload(ref: GuideRef): void {
    const key = guideKey(ref);
    const job = this.downloadJobs.get(key);
    if (!job) return;
    job.abort.abort();
    this.downloadJobs.delete(key);
    const { current, queued } = this.downloadState;
    this.setDownloads({ queued: queued.filter((r) => guideKey(r) !== key), current: current && guideKey(current.ref) === key ? undefined : current });
  }

  dismissFailed(ref: GuideRef): void {
    this.setDownloads({ failed: this.downloadState.failed.filter((f) => guideKey(f.ref) !== guideKey(ref)) });
  }

  private async runDownload(ref: GuideRef, key: string, opts: { refresh?: boolean; fromHub?: boolean; libraryKey?: string }, signal: AbortSignal): Promise<void> {
    if (signal.aborted) return;
    const progress = (done: number, total: number, phase?: DownloadPhase, images?: { done: number; total: number }) => {
      signal.throwIfAborted();
      this.setDownloads({ current: { ref, done, total, phase, images } });
    };
    this.setDownloads({ queued: this.downloadState.queued.filter((r) => guideKey(r) !== key) });
    progress(0, 0);
    let error: string | undefined;
    try {
      await this.getGuide(ref, { ...opts, onProgress: progress, signal });
    } catch (e) {
      if (!(e instanceof HubDeclined)) error = String((e as Error).message ?? e);
    }
    if (signal.aborted) return;
    this.downloadJobs.delete(key);
    this.setDownloads({ current: undefined, failed: error ? [...this.downloadState.failed, { ref, error, ...opts }] : this.downloadState.failed });
  }

  /** Current queue state; the same object until something changes (fits `useSyncExternalStore`). */
  downloads(): DownloadState { return this.downloadState; }
  subscribeDownloads(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }
  private setDownloads(change: Partial<DownloadState>) {
    this.downloadState = { ...this.downloadState, ...change };
    this.listeners.forEach((l) => l());
  }

  /** The guide as a reader shows it: saved or freshly downloaded content, adjusted by its provider's `view` hook. */
  async view(ref: GuideRef, opts: GuideOptions = {}): Promise<ViewDoc> {
    const doc = toViewDoc(await this.getGuide(ref, opts));
    return this.provider(ref.provider).view?.(doc) ?? doc;
  }

  /** `view` for the reader, with the guide's reading state brought up to date from the hub first. */
  async openGuide(ref: GuideRef, opts?: GuideOptions): Promise<{ doc: ViewDoc; saved?: SavedGuide }> {
    const key = guideKey(ref);
    const synced = (await this.isSaved(ref)) && this.sync.beforeOpen(key);
    const doc = await this.view(ref, opts);
    await (synced || this.sync.beforeOpen(key));
    return { doc, saved: await this.savedGuide(key) };
  }

  private async download(ref: GuideRef, key: string, opts: GuideOptions): Promise<GuideContent> {
    const http = this.http;
    // Downloads run one at a time (the queue), so the flag only covers this guide's requests plus any search made meanwhile.
    const rescrape = opts.refresh && !opts.fromHub;
    if (http && rescrape) http.fresh = true;
    const hubCopy = rescrape ? undefined : await this.fromHub(ref, key, opts);
    let content = hubCopy === 'on-device' ? undefined : hubCopy;
    let failedImages: string[] = [];
    try {
      if (!content) {
        ({ content, failed: failedImages } = await fetchGuideWithImages(this.provider(ref.provider), ref, http, this.limits, opts.onProgress, opts.signal));
        // Scraped on-device, the hub's cache lacks the guide and a build would scrape the whole site again.
        if (this.hubFirst && hubCopy !== 'on-device') void this.hub?.build(ref).catch(() => {});
      }
    } finally {
      if (http) http.fresh = false;
    }
    opts.signal?.throwIfAborted();
    await this.store.put(key, content);
    const isNew = !(await this.find(key));
    const kept = isNew ? (await this.notes.all()).find((n) => n.key === key) : undefined;
    if (isNew && !kept) await this.sync.forget(key);
    const home = opts.libraryKey ?? (await this.find(key))?.game.key ?? gameKey(ref);
    await this.update(home, (game) => {
      const prev = game.guides.find((g) => g.key === key) ?? kept;
      game.guides = [...game.guides.filter((g) => g !== prev), { bookmarks: [], ...prev, key, ref, savedAt: this.now(), ...sizes(content), failedImages, missingPages: missingPages(content), parser: PARSER_STAMPS[ref.provider] }];
    }, ref);
    if (kept) await this.notes.remove(key);
    void this.ensureArt(home);
    void this.sync.sync(key, 'pull');
    return content;
  }

  /**
   * The guide from the hub's archive: undefined when the hub is not asked or has no current archive (scrape instead). An unreachable
   * hub asks `confirmHubFallback`; 'on-device' when the user agreed to scrape without it.
   */
  private async fromHub(ref: GuideRef, key: string, opts: GuideOptions): Promise<GuideContent | 'on-device' | undefined> {
    if (!this.hub || !(this.hubFirst || opts.fromHub)) return undefined;
    // Already known to be unreachable: asking again about on-device would only get in the way.
    if (hubState() !== 'up' && this.confirmHubFallback) return 'on-device';
    let info;
    try {
      info = await this.hub.info(key);
    } catch (e) {
      if (!(e instanceof HubError) || !this.confirmHubFallback) throw e;
      if (await this.confirmHubFallback(e.message)) return 'on-device';
      throw new HubDeclined();
    }
    if (!info || info.parser !== PARSER_STAMPS[ref.provider]) return undefined;
    opts.onProgress?.(0, 0, 'hub-found');
    await new Promise((resolve) => setTimeout(resolve, this.hubFoundHoldMs));
    opts.signal?.throwIfAborted();
    const gz = await this.hub.download(info, (done, total) => { opts.signal?.throwIfAborted(); opts.onProgress?.(done, total, 'hub-download'); });
    return (await unpackArchive(gz, (done, total) => opts.onProgress?.(done, total, 'hub-unpack'))).content;
  }

  /** Sends a saved guide, images included, to the hub so other devices get it from there. */
  async uploadToHub(key: string): Promise<void> {
    const saved = (await this.savedGuide(key))!;
    await this.hub!.upload(saved.ref, await packArchive(saved.ref, (await this.store.get(key))!), saved.parser);
  }

  /**
   * The hub archives this device can use (built by its parser code): `notSaved` lists those it has not saved, `saved` holds the keys of
   * those it has; `otherParser` counts archives hidden because other parser code built them (another app version). Throws `HubError`
   * with the reason when the hub cannot be reached.
   */
  async hubGuides(): Promise<HubGuides> {
    const infos = await this.hub!.list();
    await this.hubLists.put({ key: this.hub!.base, infos });
    return this.offers(infos);
  }

  /** `hubGuides` as the hub last answered, for when it is out of reach. Undefined without a hub or before it ever answered. */
  async keptHubGuides(): Promise<HubGuides | undefined> {
    const kept = this.hub && (await this.hubLists.all()).find((list) => list.key === this.hub!.base);
    // Archives this app version cannot read are not reported from a kept list: the hub may have rebuilt them since.
    return kept && { ...(await this.offers(kept.infos)), otherParser: 0 };
  }

  private async offers(infos: HubArchiveInfo[]): Promise<HubGuides> {
    const local = new Set((await this.library()).map((g) => g.key));
    const usable = infos.filter((info) => info.parser === PARSER_STAMPS[info.ref.provider]);
    return { notSaved: usable.filter((info) => !local.has(info.key)).map((info) => info.ref), saved: new Set(usable.filter((info) => local.has(info.key)).map((info) => info.key)), otherParser: infos.length - usable.length };
  }

  /** The saved cover of a hub guide, without looking one up. */
  private async keptCover(key: string): Promise<HubCover | undefined> {
    const covers = await (this.keptCovers ??= this.hubCovers.all().then((all) => new Map(all.map((cover) => [cover.key, cover]))));
    return covers.get(key);
  }

  /** A hub guide of a game saved here shows that game's art. */
  private async libraryArt(ref: GuideRef): Promise<SavedAsset | undefined> {
    const games = [...(await this.records()).values()];
    return games.find((game) => game.art?.image && game.sources.some((source) => source.provider === ref.provider && source.gameId === ref.gameId))?.art!.image;
  }

  async keptHubCover(ref: GuideRef): Promise<SavedAsset | undefined> {
    const saved = await this.libraryArt(ref);
    if (saved) return saved;
    const kept = await this.keptCover(gameKey(ref));
    if (kept && !kept.small) {
      Object.assign(kept, { image: await this.shrinkArt(kept.image), small: true });
      await this.hubCovers.put(kept);
    }
    return kept?.image;
  }

  /**
   * Cover art for a hub guide: the library's for that game, else from the same sources as a saved game. A kept cover is
   * replaced only by a source above its own. A game without one is looked up again next session.
   */
  async hubCover(ref: GuideRef): Promise<SavedAsset | undefined> {
    return (await this.libraryArt(ref)) ?? this.findHubCover(ref);
  }

  private findHubCover(ref: GuideRef): Promise<SavedAsset | undefined> {
    const key = gameKey(ref);
    if (!this.hubArt.has(key)) {
      this.hubArt.set(key, (async () => {
        let image = await this.keptHubCover(ref);
        const kept = await this.keptCover(key);
        const game: GameRecord = { ...newGame(ref), ...(kept && { art: { image, source: coverSource(kept) } }) };
        await this.findArt(game, [ref], async (url, http, source = undefined) => {
          const full = await fetchImage(http, url);
          if (!full) return false;
          image = await this.shrinkArt(full);
          const cover: HubCover = { key, image, small: true, source: source ?? 'other' };
          await this.hubCovers.put(cover);
          (await this.keptCovers)!.set(key, cover);
          return true;
        });
        return image;
      })().catch(() => undefined));
    }
    return this.hubArt.get(key)!;
  }

  /** Refetches only the images a saved guide failed to save, then updates its record. Resolves to how many are still missing. */
  async retryImages(key: string, onProgress?: (done: number, total: number) => void): Promise<number> {
    const content = (await this.store.get(key))!;
    const failed = await this.addAssets(content, (await this.savedGuide(key))!.failedImages ?? [], onProgress);
    await this.store.put(key, content);
    await this.updateGuide(key, (g) => { Object.assign(g, sizes(content)); g.failedImages = failed; });
    return failed.length;
  }

  /** Refetches only the pages a download skipped as blocked (the provider may ask the user to clear the challenge again). Resolves to how many are still missing. */
  async retryPages(key: string, onProgress?: (done: number, total: number) => void): Promise<number> {
    const saved = (await this.savedGuide(key))!;
    const content = (await this.store.get(key))!;
    if (content.kind !== 'pages') return 0;
    const provider = this.provider(saved.ref.provider);
    const stubs = content.pages.filter((p) => p.missing);
    const recovered: GuidePage[] = [];
    for (const [i, stub] of stubs.entries()) {
      onProgress?.(i, stubs.length);
      const page = await provider.fetchPage!(saved.ref, stub);
      if (page.missing) continue;
      content.pages[content.pages.indexOf(stub)] = page;
      recovered.push(page);
    }
    const failed = await this.addAssets(content, imageUrls({ kind: 'pages', pages: recovered }));
    await this.store.put(key, content);
    await this.updateGuide(key, (g) => { Object.assign(g, sizes(content)); g.failedImages = [...(g.failedImages ?? []), ...failed]; g.missingPages = missingPages(content); });
    return missingPages(content);
  }

  /** Saves `urls` into the guide's assets; resolves to the ones that failed. */
  private async addAssets(content: GuideContent, urls: string[], onProgress?: (done: number, total: number) => void): Promise<string[]> {
    const http = this.http!;
    const used = assetBytes(content.assets);
    const { assets, failed } = await fetchAssets({ getBytes: (u) => http.getBytes!(u) }, urls, this.limits, onProgress, used);
    content.assets = { ...content.assets, ...assets };
    sizeImages(content);
    return failed;
  }

  /**
   * Gives a game its cover art and saves it with the record: from the best art source that has the game (`ART_SOURCES`), else
   * scraped by the provider of one of its guides. Runs once per game per session, one game at a time (it costs a page request
   * plus an image), and never throws: a game without art shows its name on a grey tile. Resolves true when art was added.
   * Called when a game is first saved, and lazily from home for games where `wantsArt` holds.
   */
  ensureArt(key: string): Promise<boolean> {
    let job = this.artJobs.get(key);
    if (!job) {
      job = this.artTail.then(() => this.fetchArt(key)).catch(() => false).finally(() => this.artDone.add(key));
      this.artTail = job;
      this.artJobs.set(key, job);
    }
    return job;
  }

  /** Sources to skip from now on. Art already saved stays, and every game is looked at again. */
  setArtOff(off: ArtProvider[]): void {
    this.artOff = off;
    this.artJobs.clear();
    this.artDone.clear();
    this.hubArt.clear();
  }

  private art(id: ArtProvider): CoverArtSource | undefined { return this.artOff.includes(id) ? undefined : this.artSources[id]; }

  /** The sources that are on and above the one the game's art came from. */
  private betterArt(game: GameRecord): ArtSource[] {
    const held = game.art?.source ? ART_SOURCES.indexOf(game.art.source) : ART_SOURCES.length;
    return ART_SOURCES.slice(0, held).filter((source) => this.art(PROVIDER_OF[source]));
  }

  /** Whether `ensureArt` could still improve the game's art this session. */
  wantsArt(game: GameRecord): boolean {
    return !this.artDone.has(game.key) && (!game.art?.image || this.betterArt(game).length > 0);
  }

  private async fetchArt(key: string): Promise<boolean> {
    const game = (await this.records()).get(key);
    if (!game) return false;
    const adopted = !game.art?.image && await this.adoptHubCover(game);
    return await this.findArt(game, game.guides.map((g) => g.ref), (url, http, source) => this.saveArt(key, url, http, source)) || adopted;
  }

  /** Starts a game downloaded from the hub with the cover its tile already had, so only a better source is asked again. */
  private async adoptHubCover(game: GameRecord): Promise<boolean> {
    for (const { provider, gameId } of game.sources) {
      const cover = await this.keptCover(gameKey({ provider, gameId }));
      if (!cover) continue;
      await this.update(game.key, (g) => { g.art = { image: cover.image, small: cover.small, source: coverSource(cover) }; });
      return true;
    }
    return false;
  }

  /** Saves the first art that improves on `game.art`. A source that fails or has nothing for the game leaves it to the next one. */
  private async findArt(game: GameRecord, refs: GuideRef[], save: SaveArt): Promise<boolean> {
    for (const source of this.betterArt(game)) {
      const art = this.art(PROVIDER_OF[source])!;
      const url = await art.find(game).catch(() => undefined);
      if (url && await save(url, art.http, source).catch(() => false)) return true;
    }
    if (game.art?.image || this.artOff.includes('sites') || !this.http?.getBytes) return false;
    const ref = refs.find((r) => this.provider(r.provider).fetchArtUrl);
    if (!ref) return false;
    const url = await this.provider(ref.provider).fetchArtUrl!(ref);
    return !!url && save(url, this.http);
  }

  private async saveArt(key: string, url: string, http: ByteHttpClient | HttpClient, source?: ArtSource): Promise<boolean> {
    const full = await fetchImage(http, url);
    if (!full) return false;
    const image = await this.shrinkArt(full);
    await this.update(key, (g) => { g.art = { url, image, small: true, ...(source && { source }) }; });
    return true;
  }

  /** Shrinks art that an older version, or a backup from one, saved full size. */
  async shrinkSavedArt(key: string): Promise<void> {
    const art = (await this.records()).get(key)!.art!;
    const image = await this.shrinkArt(art.image!);
    // Unless new art was saved meanwhile.
    await this.update(key, (g) => { if (g.art === art) g.art = { url: art.url, source: art.source, image, small: true }; });
  }

  // ---- offline guide list and per-game state ----
  /** Every saved guide, newest download first. */
  async library(): Promise<SavedGuide[]> { return [...(await this.records()).values()].flatMap((g) => g.guides).sort((a, b) => b.savedAt - a.savedAt); }
  /** Games with saved guides: pinned first, then most recently read. `filter` matches game titles. */
  async libraryGames(filter = ''): Promise<LibraryGame[]> { return groupLibrary([...(await this.records()).values()], filter); }
  async isSaved(ref: GuideRef): Promise<boolean> { return !!(await this.savedGuide(guideKey(ref))); }
  async savedGuide(key: string): Promise<SavedGuide | undefined> { return (await this.find(key))?.guide; }
  async removeSaved(key: string): Promise<void> {
    await this.store.remove(key);
    await this.removeEmbeddings(key);
    const game = (await this.find(key))?.game;
    if (game) await this.update(game.key, (g) => { g.guides = g.guides.filter((x) => x.key !== key); if (g.lastGuide === key) delete g.lastGuide; });
  }
  /** `keepNotes`: each guide's reading position, bookmarks and AI entries stay behind and return if the guide is downloaded again. */
  async removeGame(key: string, keepNotes: boolean): Promise<void> {
    const game = (await this.records()).get(key);
    for (const g of game?.guides ?? []) {
      await this.store.remove(g.key);
      await this.removeEmbeddings(g.key);
      if (keepNotes) await this.notes.put({ key: g.key, ...pickState(g) });
      else await this.notes.remove(g.key);
    }
    (await this.records()).delete(key);
    this.artJobs.delete(key);
    this.artDone.delete(key);
    await this.gameStore.remove(key);
  }
  async clearLibrary(): Promise<void> {
    for (const key of [...(await this.records()).keys()]) await this.removeGame(key, false);
    for (const n of await this.notes.all()) await this.notes.remove(n.key);
  }

  // ---- storage ----
  /**
   * What one game takes up, or the whole library with `browserUsed` (`navigator.storage.estimate().usage`), whose excess over the
   * measured parts counts as other. Guides are read one at a time.
   */
  async storageUse(only?: string, browserUsed = 0): Promise<StorageUse> {
    const games = [...(await this.records()).values()].filter((game) => !only || game.key === only);
    const use: StorageUse = { text: 0, images: 0, covers: 0, progress: 0, embeddings: 0, other: 0 };
    const keys = new Set<string>();
    for (const game of games) {
      use.covers += game.art?.image?.bytes.length ?? 0;
      for (const guide of game.guides) {
        keys.add(guide.key);
        const images = guide.imageBytes ?? (await this.measureImages(guide.key));
        use.images += images;
        use.text += guide.bytes - images;
        use.progress += jsonLength([pickState(guide)]);
        for (const store of [this.embeddings, this.localEmbeddings]) use.embeddings += (await store?.get(guide.key))?.vectors.byteLength ?? 0;
      }
    }
    if (!only) use.progress += jsonLength(await this.notes.all());
    use.other = jsonLength((await this.syncRecords.all()).filter((record) => !only || keys.has(record.key)));
    for (const cover of await this.hubCovers.all()) if (!only || cover.key === only) use.other += cover.image.bytes.length;
    if (!only) use.other = Math.max(use.other, browserUsed - use.text - use.images - use.covers - use.progress - use.embeddings);
    return use;
  }
  /** Guides saved before `imageBytes` was recorded: read from the body once, then kept. */
  private async measureImages(key: string): Promise<number> {
    const imageBytes = assetBytes((await this.store.get(key))?.assets);
    await this.updateGuide(key, (g) => { g.imageBytes = imageBytes; });
    return imageBytes;
  }
  /** Every guide's search data, the server model's and the on-device one's apart. */
  async searchStores(): Promise<SearchStore[]> {
    const found: SearchStore[] = [];
    for (const game of await this.libraryGames()) {
      for (const guide of game.guides) {
        for (const [store, onDevice] of [[this.embeddings, false], [this.localEmbeddings, true]] as const) {
          const kept = await store?.get(guide.key);
          if (kept) found.push({ game, guide, onDevice, bytes: kept.vectors.byteLength, remove: () => store!.remove(guide.key) });
        }
      }
    }
    return found;
  }
  private async removeEmbeddings(key: string): Promise<void> {
    await this.embeddings?.remove(key);
    await this.localEmbeddings?.remove(key);
  }
  /** Drops search embeddings, of one game or all; they are made again at the next search. Saved answers do not need them. */
  async clearSearchData(only?: string): Promise<void> {
    for (const game of (await this.records()).values()) {
      if (only && game.key !== only) continue;
      for (const guide of game.guides) await this.removeEmbeddings(guide.key);
    }
  }

  markRead(key: string): Promise<void> { return this.updateGuide(key, (g, game) => { g.lastReadAt = this.now(); game.lastGuide = key; }); }
  /** Counts as reading, so of two devices the one read on last has the newer `lastReadAt`, however long ago the guide was opened there. */
  savePosition(key: string, position: ReadingPosition): Promise<void> { return this.updateGuide(key, (g) => { g.position = position; g.lastReadAt = this.now(); }); }
  setReflow(key: string, on: boolean): Promise<void> { return this.updateGuide(key, (g) => { g.reflow = on; }); }
  setPinned(game: string, on: boolean): Promise<void> { return this.update(game, (g) => { g.pinned = on; }); }
  setFinished(game: string, on: boolean): Promise<void> { return this.update(game, (g) => { g.finished = on; }); }
  setAchievements(game: string, progress: RaGameProgress | undefined): Promise<void> { return this.update(game, (g) => { g.achievements = progress; }); }
  async bookmarks(key: string): Promise<Bookmark[]> { return [...((await this.savedGuide(key))?.bookmarks ?? [])]; }
  async addBookmark(key: string, b: Pick<Bookmark, 'label' | 'pos'>): Promise<Bookmark> {
    const bm: Bookmark = { ...b, id: `${this.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, createdAt: this.now() };
    await this.updateGuide(key, (g) => { g.bookmarks.push(bm); });
    return bm;
  }
  removeBookmark(key: string, id: string): Promise<void> { return this.updateGuide(key, (g) => { g.bookmarks = g.bookmarks.filter((b) => b.id !== id); }); }

  async summaries(key: string): Promise<SavedSummary[]> { return [...((await this.savedGuide(key))?.summaries ?? [])].sort((a, b) => b.createdAt - a.createdAt); }
  /** Adds the summary, or replaces the one with the same id (a regenerated one). */
  saveSummary(key: string, summary: SavedSummary): Promise<void> {
    return this.updateGuide(key, (g) => { g.summaries = [...(g.summaries ?? []).filter((s) => s.id !== summary.id), summary]; Object.assign(g, capAiEntries(g)); });
  }
  removeSummary(key: string, id: string): Promise<void> { return this.updateGuide(key, (g) => { g.summaries = (g.summaries ?? []).filter((s) => s.id !== id); }); }

  async searches(key: string): Promise<SavedSearch[]> { return [...((await this.savedGuide(key))?.searches ?? [])].sort((a, b) => b.createdAt - a.createdAt); }
  /** Adds the search; the same question asked again replaces its earlier answer. */
  saveSearch(key: string, search: SavedSearch): Promise<void> {
    const asked = search.question.toLowerCase();
    return this.updateGuide(key, (g) => {
      const earlier = g.searches?.find((s) => s.question.toLowerCase() === asked);
      g.searches = [...(g.searches ?? []).filter((s) => s !== earlier), { ...search, id: earlier?.id ?? search.id }];
      Object.assign(g, capAiEntries(g));
    });
  }
  removeSearch(key: string, id: string): Promise<void> { return this.updateGuide(key, (g) => { g.searches = (g.searches ?? []).filter((s) => s.id !== id); }); }

  // ---- backup ----
  /** The given games (all when omitted) with their guide bodies. Settings and credentials are not included. */
  async exportGames(keys?: string[]): Promise<Backup> {
    const games = [...(await this.records()).values()].filter((g) => !keys || keys.includes(g.key));
    const exported = [];
    for (const game of games) {
      const content: Record<string, GuideContent> = {};
      for (const g of game.guides) content[g.key] = (await this.store.get(g.key))!;
      exported.push({ game: structuredClone(game), content });
    }
    return { format: 'wutdo-backup', version: 1, exportedAt: this.now(), games: exported, ...(!keys && { notes: await this.notes.all() }) };
  }
  /** Merges a backup in (`mergeGame`); guide bodies are only taken when the file's copy is new or newer. Returns the games touched. */
  async importBackup(backup: Backup): Promise<number> {
    const games = await this.records();
    for (const { game, content } of backup.games) {
      const mine = games.get(game.key);
      for (const g of game.guides) {
        const have = mine?.guides.find((x) => x.key === g.key);
        if (!have) await this.sync.forget(g.key);
        if (!have || g.savedAt > have.savedAt) await this.store.put(g.key, content[g.key]!);
      }
      const merged = mine ? mergeGame(mine, game) : game;
      games.set(merged.key, merged);
      await this.gameStore.put(merged);
    }
    const kept = new Set((await this.notes.all()).map((n) => n.key));
    for (const n of backup.notes ?? []) {
      if (kept.has(n.key) || (await this.find(n.key))) continue;
      await this.sync.forget(n.key);
      await this.notes.put(n);
    }
    return backup.games.length;
  }

  private records(): Promise<Map<string, GameRecord>> { return (this.games ??= this.gameStore.all().then((l) => new Map(l.map((g) => [g.key, g])))); }
  private async find(guide: string) {
    for (const game of (await this.records()).values()) {
      const found = game.guides.find((g) => g.key === guide);
      if (found) return { game, guide: found };
    }
  }
  /** Edits a game record and saves it; a game seen for the first time is created from `ref`. */
  private async update(key: string, fn: (g: GameRecord) => void, ref?: GuideRef): Promise<void> {
    const games = await this.records();
    const game = games.get(key) ?? (ref ? newGame(ref) : undefined);
    if (!game) return;
    fn(game);
    games.set(key, game);
    await this.gameStore.put(game);
  }
  private async updateGuide(key: string, fn: (g: SavedGuide, game: GameRecord) => void): Promise<void> {
    const found = await this.find(key);
    if (found) await this.update(found.game.key, (game) => fn(game.guides.find((g) => g.key === key)!, game));
  }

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

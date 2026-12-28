import type { GuideRef } from '../types';
import { HubError } from '../hub';
import { type GameRecord, type ReadingState, type RecordStore, type SavedGuide, capAiEntries, lastRead } from './game';

/** Raised only for a breaking change; a new `ReadingState` field is not one. A package with a newer version is left alone. */
export const SYNC_VERSION = 1;

/**
 * How each field merges: `latest` fields move together with the most recent reading, `byId` lists are combined item by item.
 * Keeping progress after a delete, backups and sync all work from this table.
 */
const RULES = {
  lastReadAt: 'latest', position: 'latest', reflow: 'latest',
  bookmarks: 'byId', summaries: 'byId', searches: 'byId',
} satisfies Record<keyof ReadingState, 'latest' | 'byId'>;

const FIELDS = Object.keys(RULES) as Array<keyof ReadingState>;
const LATEST = FIELDS.filter((field) => RULES[field] === 'latest');
const LISTS = FIELDS.filter((field) => RULES[field] === 'byId') as Array<'bookmarks' | 'summaries' | 'searches'>;
const PLACE = ['lastReadAt', 'position'] as const;

type Entry = { id: string; createdAt: number };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

const only = (state: ReadingState, fields: readonly (keyof ReadingState)[]) =>
  Object.fromEntries(fields.filter((field) => state[field] !== undefined).map((field) => [field, state[field]])) as Partial<ReadingState>;

/** A copy of just the reading state, without the download's own fields. */
export const pickState = (guide: ReadingState) => structuredClone(only(guide, FIELDS)) as ReadingState;

/** An entry on one side only was added there, or deleted on the other side when `base` had it. */
function mergeList(base: Entry[], mine: Entry[], theirs: Entry[]): Entry[] {
  const before = new Set(base.map((entry) => entry.id));
  const theirsById = new Map(theirs.map((entry) => [entry.id, entry]));
  const mineIds = new Set(mine.map((entry) => entry.id));
  const kept = mine.flatMap((entry) => {
    const other = theirsById.get(entry.id);
    if (other) return [other.createdAt > entry.createdAt ? other : entry];
    return before.has(entry.id) ? [] : [entry];
  });
  const added = theirs.filter((entry) => !mineIds.has(entry.id) && !before.has(entry.id));
  // One order on every device, or two devices would keep sending each other their own.
  return [...kept, ...added].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
}

/** Three-way merge; `base` is the state both sides last agreed on. Without it nothing counts as deleted. */
export function mergeState(base: ReadingState | undefined, mine: ReadingState, theirs: ReadingState): ReadingState {
  const changed = (side: ReadingState) => !base || LATEST.some((field) => !same(side[field], base[field]));
  const newer = (theirs.lastReadAt ?? 0) > (mine.lastReadAt ?? 0) ? theirs : mine;
  const read = !changed(mine) ? theirs : !changed(theirs) ? mine : newer;
  const lists = LISTS.filter((field) => mine[field] || theirs[field]).map((field) => [field, mergeList(base?.[field] ?? [], mine[field] ?? [], theirs[field] ?? [])]);
  return capAiEntries({ bookmarks: [], ...Object.fromEntries(LATEST.map((field) => [field, read[field]])), ...Object.fromEntries(lists) });
}

export interface SyncInfo {
  key: string;
  /** Set by the hub when it creates the package: tells a wiped or different hub from the one last synced with. */
  id: string;
  /** Set by the hub on every write. */
  rev: string;
  updatedAt: number;
  updatedBy: string;
}

/** One guide's reading state on the hub. `state` may hold fields a newer app added. */
export interface SyncPackage extends SyncInfo {
  format: 'wutdo-sync';
  version: number;
  ref: GuideRef;
  state: ReadingState;
}

/** `state` holds changed fields only; the hub keeps the others. No `baseRev` creates the package. */
export interface SyncPatch { key: string; ref: GuideRef; version: number; state: Partial<ReadingState>; baseRev?: string }

/** The hub side of sync; `HubSync` is the real one. */
export interface SyncSource {
  list(): Promise<SyncInfo[]>;
  get(key: string): Promise<SyncPackage | undefined>;
  /** `current` instead of `saved` when the hub's package is not at `baseRev`; undefined there means it has none. */
  patch(patch: SyncPatch): Promise<{ saved: SyncInfo } | { current: SyncPackage | undefined }>;
}

/** What a device remembers per guide: whether sync is off here, and the hub package as last synced. */
export interface SyncRecord { key: string; off?: boolean; base?: SyncPackage }

/** The library as sync sees it. `edit` runs its callback on the record as it is at that moment. */
export interface SyncedLibrary {
  all(): Promise<SavedGuide[]>;
  get(key: string): Promise<SavedGuide | undefined>;
  edit(key: string, fn: (guide: SavedGuide, game: GameRecord) => void): Promise<void>;
}

/** `push`: send local changes. `pull`: check the hub first. `place`: send only where the reader is, and only if it moved. */
export type SyncMode = 'push' | 'pull' | 'place';

const SWEEP_GAP_MS = 60_000;
const OPEN_WAIT_MS = 1_500;

/** Keeps saved guides' reading state in step with the hub. Failures are logged and left for the next trigger; it never retries on a timer. */
export class GuideSync {
  private records?: Promise<Map<string, SyncRecord>>;
  private tails = new Map<string, Promise<void>>();
  private epochs = new Map<string, number>();
  private active: ReadonlySet<string> = new Set();
  private hiding = new Map<string, ReturnType<typeof setTimeout>>();
  private listeners = new Set<() => void>();
  private unreachable = false;
  private sweep = 0;
  private sweptAt = -Infinity;

  constructor(private library: SyncedLibrary, private store: RecordStore<SyncRecord>, private source?: SyncSource, private opts: { now?: () => number; log?: (line: string) => void; holdMs?: number } = {}) {}

  /** Guides syncing right now; the same object until that changes. */
  syncing(): ReadonlySet<string> { return this.active; }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Never rejects. `tries` bounds how often a write is repeated because the hub had moved on. */
  sync(key: string, mode: SyncMode = 'push', tries = 3): Promise<void> {
    const source = this.source;
    if (!source) return Promise.resolve();
    const job = (this.tails.get(key) ?? Promise.resolve()).then(() => this.run(source, key, mode, tries)).catch((e: Error) => this.failed(e));
    this.tails.set(key, job);
    return job;
  }

  /** Syncs every guide that differs from the hub, at most once a minute while the hub answers. */
  async syncAll(): Promise<void> {
    const now = (this.opts.now ?? Date.now)();
    if (!this.source || now - this.sweptAt < SWEEP_GAP_MS) return;
    const guides: SavedGuide[] = [];
    for (const guide of await this.library.all()) if (!(await this.record(guide.key)).off) guides.push(guide);
    if (!guides.length) return;
    this.sweptAt = now;
    const sweep = ++this.sweep;
    let onHub: Map<string, SyncInfo>;
    try {
      onHub = new Map((await this.source.list()).map((info) => [info.key, info]));
    } catch (e) { this.sweptAt = -Infinity; return this.failed(e as Error); }
    this.unreachable = false;
    for (const guide of guides) {
      if (sweep !== this.sweep) { this.sweptAt = -Infinity; return; }
      if (this.unreachable) { this.sweptAt = -Infinity; return; }
      const { base } = await this.record(guide.key);
      await this.sync(guide.key, base && onHub.get(guide.key)?.rev === base.rev ? 'push' : 'pull');
    }
  }

  /** Stops a running `syncAll` after its current guide; the app went to the background. */
  pause(): void { this.sweep++; }

  /** Brings a guide up to date before it opens, without holding it up for long, or at all when the hub did not answer last time. */
  async beforeOpen(key: string): Promise<void> {
    if (!this.source || this.unreachable) return;
    await Promise.race([this.sync(key, 'pull'), new Promise((resolve) => setTimeout(resolve, OPEN_WAIT_MS))]);
  }

  async isOn(keys: string[]): Promise<boolean> {
    return (await Promise.all(keys.map((key) => this.record(key)))).every((record) => !record.off);
  }

  /** Off only stops this device; the hub keeps its copy. */
  async setOn(keys: string[], on: boolean): Promise<void> {
    for (const key of keys) await this.save({ ...(await this.record(key)), off: !on });
    if (on) for (const key of keys) void this.sync(key, 'pull');
  }

  /**
   * Must run whenever a guide enters the library without its earlier reading state. Its base would otherwise make the missing
   * bookmarks look deleted by the user, and sync would delete them everywhere.
   */
  async forget(key: string): Promise<void> {
    this.epochs.set(key, this.epoch(key) + 1);
    if ((await this.record(key)).base) await this.saveBase(key, undefined);
  }

  private epoch(key: string) { return this.epochs.get(key) ?? 0; }

  private async run(source: SyncSource, key: string, mode: SyncMode, tries: number): Promise<void> {
    const epoch = this.epoch(key);
    const current = () => this.epoch(key) === epoch;
    if ((await this.record(key)).off || !(await this.library.get(key))) return;
    let hide: (() => void) | undefined;
    const show = () => { if (mode !== 'place') hide ??= this.show(key); };
    try {
      if (mode === 'pull' || !(await this.record(key)).base) {
        show();
        if (!(await this.settle(key, await source.get(key), current))) return;
      }
      for (; tries > 0; tries--) {
        const { base } = await this.record(key);
        const guide = await this.library.get(key);
        if (!guide || !current()) return;
        const state = pickState(guide);
        const fields = !base ? FIELDS : mode !== 'place' ? FIELDS.filter((field) => !same(state[field], base.state[field])) : same(state.position, base.state.position) ? [] : PLACE;
        if (base && !fields.length) return;
        const change = only(state, fields);
        show();
        const answer = await source.patch({ key, ref: guide.ref, version: SYNC_VERSION, state: change, baseRev: base?.rev });
        this.unreachable = false;
        if ('saved' in answer) {
          if (current()) await this.saveBase(key, { format: 'wutdo-sync', version: SYNC_VERSION, ref: guide.ref, ...answer.saved, state: { ...base?.state, ...change } as ReadingState });
          return;
        }
        if (!(await this.settle(key, answer.current, current))) return;
      }
    } finally { hide?.(); }
  }

  /** Merges the hub's package into the guide and makes it the new base. False when this guide cannot be synced now. */
  private async settle(key: string, theirs: SyncPackage | undefined, current: () => boolean): Promise<boolean> {
    if (theirs && theirs.version > SYNC_VERSION) { this.opts.log?.(`sync ${key}: made by a newer app version`); return false; }
    const { base } = await this.record(key);
    if (theirs) {
      const agreed = base?.id === theirs.id ? base.state : undefined;
      await this.library.edit(key, (guide, game) => {
        if (!current()) return;
        Object.assign(guide, mergeState(agreed, pickState(guide), theirs.state));
        game.lastGuide = lastRead(game.guides) ?? game.lastGuide;
      });
    }
    if (!current()) return false;
    // After the guide: a base ahead of its guide would read as the user having deleted things.
    await this.saveBase(key, theirs);
    return true;
  }

  private failed(e: Error) {
    if (e instanceof HubError) this.unreachable = true;
    this.opts.log?.(`sync failed: ${e.message}`);
  }

  /** Lists the guide as syncing until the returned function is called, and for one full turn of the app's icon at least. */
  private show(key: string): () => void {
    const shownAt = Date.now();
    const set = (change: (keys: Set<string>) => void) => { const keys = new Set(this.active); change(keys); this.active = keys; this.listeners.forEach((listener) => listener()); };
    clearTimeout(this.hiding.get(key));
    set((keys) => keys.add(key));
    return () => { this.hiding.set(key, setTimeout(() => set((keys) => keys.delete(key)), Math.max(0, (this.opts.holdMs ?? 1000) - (Date.now() - shownAt)))); };
  }

  private loaded() { return (this.records ??= this.store.all().then((all) => new Map(all.map((record) => [record.key, record])))); }
  private async record(key: string): Promise<SyncRecord> { return (await this.loaded()).get(key) ?? { key }; }
  private async saveBase(key: string, base: SyncPackage | undefined) { await this.save({ ...(await this.record(key)), base }); }
  private async save(record: SyncRecord): Promise<void> {
    (await this.loaded()).set(record.key, record);
    await this.store.put(record);
  }
}

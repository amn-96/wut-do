import { type EmbeddingStore, type GameRecord, type GuideEmbedding, type GuideContent, type GuideStore, type LegacyData, type RecordStore, gamesFromLegacy } from '@wutdo/core';
import { hosted } from './hubLink';

// On a hub's origin, `wutdo` can still hold the retired web reader's bodies, which have no game records and would show as saved guides.
const DB = hosted ? 'wutdo-app' : 'wutdo';
const BODY = 'body';
export const GAMES = 'games';
// Reading state of deleted guides.
export const NOTES = 'notes';
// Flags (one-time migration done) and sync records.
const STATE = 'state';
// Before game records: guide metadata (`meta`) and the shelf document (`state`/'shelf'). Left in place after migration as a backup.
const LEGACY_META = 'meta';

let db: Promise<IDBDatabase> | undefined;
function open(): Promise<IDBDatabase> {
  return (db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 4);
    req.onupgradeneeded = () => {
      for (const [name, opts] of [[LEGACY_META, { keyPath: 'key' }], [BODY, undefined], [STATE, undefined], [GAMES, { keyPath: 'key' }], [NOTES, { keyPath: 'key' }]] as const) {
        if (!req.result.objectStoreNames.contains(name)) req.result.createObjectStore(name, opts);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });

export class IndexedDbGuideStore implements GuideStore {
  async get(key: string): Promise<GuideContent | undefined> {
    return wrap((await open()).transaction(BODY).objectStore(BODY).get(key));
  }
  async put(key: string, content: GuideContent): Promise<void> {
    const tx = (await open()).transaction(BODY, 'readwrite');
    tx.objectStore(BODY).put(content, key);
    await done(tx);
  }
  async remove(key: string): Promise<void> {
    const tx = (await open()).transaction(BODY, 'readwrite');
    tx.objectStore(BODY).delete(key);
    await done(tx);
  }
}

export class IndexedDbRecordStore<T extends { key: string }> implements RecordStore<T> {
  constructor(private name: typeof GAMES | typeof NOTES) {}
  async all(): Promise<T[]> { return wrap((await open()).transaction(this.name).objectStore(this.name).getAll()); }
  async put(record: T): Promise<void> {
    const tx = (await open()).transaction(this.name, 'readwrite');
    tx.objectStore(this.name).put(record);
    await done(tx);
  }
  async remove(key: string): Promise<void> {
    const tx = (await open()).transaction(this.name, 'readwrite');
    tx.objectStore(this.name).delete(key);
    await done(tx);
  }
}

/** Kept in `state` under a prefix: a store of its own would raise the database version, and an older app could then not open the library. */
export class IndexedDbStateStore<T extends { key: string }> implements RecordStore<T> {
  constructor(private prefix: 'sync:' | 'cover:' | 'embed:' | 'embed-local:' | 'hublist:' | 'thumb:' | 'dex:') {}
  async get(key: string): Promise<T | undefined> { return wrap((await open()).transaction(STATE).objectStore(STATE).get(this.prefix + key)); }
  async all(): Promise<T[]> { return wrap((await open()).transaction(STATE).objectStore(STATE).getAll(IDBKeyRange.bound(this.prefix, `${this.prefix}\uffff`))); }
  async put(record: T): Promise<void> {
    const tx = (await open()).transaction(STATE, 'readwrite');
    tx.objectStore(STATE).put(record, this.prefix + record.key);
    await done(tx);
  }
  async remove(key: string): Promise<void> {
    const tx = (await open()).transaction(STATE, 'readwrite');
    tx.objectStore(STATE).delete(this.prefix + key);
    await done(tx);
  }
}

export const embeddings: EmbeddingStore = new IndexedDbStateStore<GuideEmbedding>('embed:');
export const localEmbeddings: EmbeddingStore = new IndexedDbStateStore<GuideEmbedding>('embed-local:');

const readLocal = <T,>(key: string): Record<string, T> => { try { return JSON.parse(localStorage.getItem(key) ?? '{}'); } catch { return {}; } };

/**
 * One-time move of the pre-game-record data (guide metadata and shelf in IndexedDB, positions and rewrap choices in localStorage)
 * into game records. Games and the done flag are written in one transaction; the old stores and keys are left untouched.
 */
export async function migrateLegacyData(): Promise<void> {
  const idb = await open();
  if (await wrap(idb.transaction(STATE).objectStore(STATE).get('games-migrated'))) return;
  const read = idb.transaction([LEGACY_META, STATE]);
  const [guides, shelf] = await Promise.all([wrap(read.objectStore(LEGACY_META).getAll()), wrap(read.objectStore(STATE).get('shelf'))]);
  const legacy: LegacyData = { guides, shelf: shelf ?? {}, positions: readLocal('guide-shelf.position'), reflow: readLocal('guide-shelf.reflow') };
  const tx = idb.transaction([GAMES, STATE], 'readwrite');
  for (const game of gamesFromLegacy(legacy)) tx.objectStore(GAMES).put(game);
  tx.objectStore(STATE).put(true, 'games-migrated');
  await done(tx);
}

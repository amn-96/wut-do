import type { GuideStore, LibraryEntry, StoredGuide } from '@guide-shelf/core';

const DB = 'guide-shelf';
// Metadata and bodies live in separate stores so the offline list never loads 400KB guides just to show titles.
const META = 'meta';
const BODY = 'body';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => { req.result.createObjectStore(META, { keyPath: 'key' }); req.result.createObjectStore(BODY); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const wrap = <T,>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
const done = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });

export class IndexedDbGuideStore implements GuideStore {
  private db = open();

  async get(key: string): Promise<StoredGuide | undefined> {
    const tx = (await this.db).transaction([META, BODY]);
    const [meta, content] = await Promise.all([wrap<LibraryEntry | undefined>(tx.objectStore(META).get(key)), wrap(tx.objectStore(BODY).get(key))]);
    return meta && content ? { ...meta, content } : undefined;
  }

  async put({ content, ...meta }: StoredGuide): Promise<void> {
    const tx = (await this.db).transaction([META, BODY], 'readwrite');
    tx.objectStore(META).put(meta);
    tx.objectStore(BODY).put(content, meta.key);
    await done(tx);
  }

  async remove(key: string): Promise<void> {
    const tx = (await this.db).transaction([META, BODY], 'readwrite');
    tx.objectStore(META).delete(key);
    tx.objectStore(BODY).delete(key);
    await done(tx);
  }

  async list(): Promise<LibraryEntry[]> {
    return wrap<LibraryEntry[]>((await this.db).transaction(META).objectStore(META).getAll());
  }
}

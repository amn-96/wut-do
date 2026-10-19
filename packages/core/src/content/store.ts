import type { GuideContent, GuideRef } from '../types';

/** A downloaded guide. `key` is `<provider>:<guide id>`. */
export interface LibraryEntry {
  key: string;
  ref: GuideRef;
  savedAt: number;
  bytes: number;
}

export interface StoredGuide extends LibraryEntry { content: GuideContent }

/**
 * Persistence seam for downloaded guides, so the same ContentService runs on web (IndexedDB) and Android (SQLite/filesystem).
 * `list` must not load guide bodies: the offline guide list renders from it.
 */
export interface GuideStore {
  get(key: string): Promise<StoredGuide | undefined>;
  put(entry: StoredGuide): Promise<void>;
  remove(key: string): Promise<void>;
  list(): Promise<LibraryEntry[]>;
}

export class MemoryGuideStore implements GuideStore {
  private m = new Map<string, StoredGuide>();
  async get(key: string) { return this.m.get(key); }
  async put(e: StoredGuide) { this.m.set(e.key, e); }
  async remove(key: string) { this.m.delete(key); }
  async list() { return [...this.m.values()].map(({ content: _c, ...meta }) => meta); }
}

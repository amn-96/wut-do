import type { GuideContent } from '../types';

/**
 * Persistence seam for downloaded guide bodies (large: text, pages, images), keyed by guide key, so the same ContentService runs on
 * web (IndexedDB) and Android (SQLite/filesystem). What is saved and how it was read lives in the game record.
 */
export interface GuideStore {
  get(key: string): Promise<GuideContent | undefined>;
  put(key: string, content: GuideContent): Promise<void>;
  remove(key: string): Promise<void>;
}

export class MemoryGuideStore implements GuideStore {
  private m = new Map<string, GuideContent>();
  async get(key: string) { return this.m.get(key); }
  async put(key: string, c: GuideContent) { this.m.set(key, c); }
  async remove(key: string) { this.m.delete(key); }
}

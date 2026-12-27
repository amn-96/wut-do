import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './atomic.js';

export const WEB_STORES = ['games', 'notes', 'sync'] as const;
export type WebStore = (typeof WEB_STORES)[number];
type Records = Record<string, { key: string }>;

/** The web reader's records (the app's game records, kept notes and what was last synced), one JSON file so the hub holds them instead of a browser. */
export function createWebState(dir: string) {
  const file = join(dir, 'webstate.json');
  const state: Record<WebStore, Records> = { games: {}, notes: {}, sync: {}, ...(() => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } })() };
  let writing: Promise<void> = Promise.resolve();
  const save = () => (writing = writing.catch(() => {}).then(() => writeAtomic(file, JSON.stringify(state))));
  return {
    all: (store: WebStore) => Object.values(state[store]),
    put(store: WebStore, record: { key: string }) { state[store][record.key] = record; return save(); },
    remove(store: WebStore, key: string) { delete state[store][key]; return save(); },
  };
}

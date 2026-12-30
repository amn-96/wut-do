/** The offline Pokédex pack and its download. Kept outside the screens so a download outlives them. */
import { DEX_VERSION, type DexPack, type HttpClient, downloadPokedex } from '@wutdo/core';
import { useSyncExternalStore } from 'react';
import { IndexedDbStateStore } from './idbStore';

const packs = new IndexedDbStateStore<DexPack & { key: string }>('dex:');
/** `pack` is null until the stored one has been looked up. */
interface DexStore { pack: DexPack | undefined | null; progress?: { done: number; total: number }; error?: string }

let state: DexStore = { pack: null };
const listeners = new Set<() => void>();
const set = (change: Partial<DexStore>) => { state = { ...state, ...change }; listeners.forEach((listener) => listener()); };

export const dexState = () => state;
export const subscribeDex = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const useDexStore = () => useSyncExternalStore(subscribeDex, dexState);

void packs.get('pack').then((stored) => set({ pack: stored?.version === DEX_VERSION ? stored : undefined }));

export async function downloadDex(http: HttpClient) {
  if (state.progress) return;
  set({ progress: { done: 0, total: 1 }, error: undefined });
  try {
    const fresh = await downloadPokedex(http, (done, total) => set({ progress: { done, total } }));
    await packs.put({ ...fresh, key: 'pack' });
    set({ pack: fresh, progress: undefined });
  } catch (e) {
    set({ progress: undefined, error: String((e as Error).message ?? e) });
  }
}

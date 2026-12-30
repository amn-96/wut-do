/** The offline Pokédex: downloaded through the guide queue like any guide, then read back from the guide store. */
import { type ContentService, DEX_VERSION, type DexPack, POKEDEX_REF, guideKey, spriteUrl, toBase64 } from '@wutdo/core';
import { useEffect, useSyncExternalStore } from 'react';
import { IndexedDbGuideStore } from './idbStore';

const store = new IndexedDbGuideStore();
export const dexKey = guideKey(POKEDEX_REF);

/** null until the saved Pokédex has been looked up. */
let pack: DexPack | undefined | null = null;
const listeners = new Set<() => void>();

async function load() {
  const saved = await store.get(dexKey);
  if (saved?.kind === 'pokedex' && saved.pack.version === DEX_VERSION) {
    for (const species of saved.pack.species) {
      const { type, bytes } = saved.assets![spriteUrl(species.id)]!;
      species.sprite = `data:${type};base64,${toBase64(bytes)}`;
    }
    pack = saved.pack;
  } else pack = undefined;
  listeners.forEach((listener) => listener());
}

/** `busy`: the download is queued or running; the store is read again when that ends. */
export function useDexPack(busy: boolean) {
  useEffect(() => { if (!busy && !pack) void load(); }, [busy]);
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => pack);
}

export async function downloadDex(service: ContentService) {
  // An outdated saved copy would otherwise be taken as already downloaded.
  await service.removeSaved(dexKey);
  void service.enqueue(POKEDEX_REF);
}

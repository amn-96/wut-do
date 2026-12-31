/** The offline Pokédex. The Android app ships it; elsewhere it downloads through the guide queue and is read back from the guide store. */
import { Capacitor } from '@capacitor/core';
import { type ContentService, DEX_VERSION, type DexPack, POKEDEX_REF, guideKey, spriteUrl, toBase64, unpackArchive } from '@wutdo/core';
import { useEffect, useSyncExternalStore } from 'react';
import { IndexedDbGuideStore } from './idbStore';

const store = new IndexedDbGuideStore();
export const dexKey = guideKey(POKEDEX_REF);

/** null until the saved Pokédex has been looked up. */
let pack: DexPack | undefined | null = null;
const listeners = new Set<() => void>();

async function stored() {
  if (!Capacitor.isNativePlatform()) return store.get(dexKey);
  // Releases before it was bundled saved a downloaded copy.
  void store.remove(dexKey);
  return (await unpackArchive(new Uint8Array(await (await fetch('/pokedex.bin')).arrayBuffer()))).content;
}

async function load() {
  const saved = await stored();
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

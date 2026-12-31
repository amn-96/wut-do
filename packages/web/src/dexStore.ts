/** The offline Pokédex, bundled with the app (scripts/fetch-pokedex.sh). */
import type { DexPack } from '@wutdo/core';
import { useEffect, useState } from 'react';
import { IndexedDbGuideStore } from './idbStore';
import packUrl from './pokedex.bin?url';
import { useGuard } from './ui';

let loaded: DexPack | undefined;
let loading: Promise<DexPack> | undefined;

async function load(): Promise<DexPack> {
  // Releases up to 0.3.0-rc.4 saved a downloaded copy.
  void new IndexedDbGuideStore().remove('pokedex:national');
  const res = await fetch(packUrl);
  if (!res.ok) throw new Error(`The Pokédex did not load (HTTP ${res.status}).`);
  const bytes = await res.arrayBuffer();
  try {
    return await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
  } catch (e) {
    await refetchSaved();
    throw new Error(`The Pokédex arrived incomplete (${bytes.byteLength} bytes, ${(e as Error).message}). Try again.`);
  }
}

/** The web app's service worker keeps files by name, so a damaged copy would be served for good. */
async function refetchSaved() {
  for (const name of (await globalThis.caches?.keys()) ?? []) {
    const cache = await caches.open(name);
    if (await cache.delete(packUrl)) await cache.add(new Request(packUrl, { cache: 'reload' }));
  }
}

export function useDexPack() {
  const [pack, setPack] = useState(loaded);
  const { err, guard, retry } = useGuard();
  useEffect(() => {
    if (!pack) void guard(async () => {
      loading ??= load().catch((e) => { loading = undefined; throw e; });
      setPack((loaded = await loading));
    });
  }, []);
  return { pack, err, retry };
}

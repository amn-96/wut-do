/** The offline Pokédex, bundled with the app (scripts/fetch-pokedex.sh). */
import type { DexPack } from '@wutdo/core';
import { useEffect, useState } from 'react';
import { IndexedDbGuideStore } from './idbStore';
import packUrl from './pokedex.bin?url';
import { useGuard } from './ui';

let loaded: DexPack | undefined;
let loading: Promise<DexPack> | undefined;

async function unpack(url: string, init?: RequestInit) {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`The Pokédex did not load (HTTP ${res.status}).`);
  const bytes = await res.arrayBuffer();
  try {
    const pack: DexPack = await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
    return { pack, bytes };
  } catch (e) {
    throw new Error(`The Pokédex arrived incomplete (${bytes.byteLength} of ${res.headers.get('content-length') ?? 'unknown'} bytes, ${(e as Error).message}).`);
  }
}

async function load(): Promise<DexPack> {
  // Releases up to 0.3.0-rc.4 saved a downloaded copy.
  void new IndexedDbGuideStore().remove('pokedex:national');
  try {
    return (await unpack(packUrl)).pack;
  } catch {
    // An iPhone's saved copy has come back empty. The service worker keeps it by name, and a query gets past it.
    const { pack, bytes } = await unpack(`${packUrl}?network`, { cache: 'reload' });
    for (const name of (await globalThis.caches?.keys()) ?? []) {
      const cache = await caches.open(name);
      if (await cache.match(packUrl)) await cache.put(packUrl, new Response(bytes));
    }
    return pack;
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

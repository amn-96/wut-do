/** The offline Pokédex, bundled with the app by scripts/build-pokedex.ts. */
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
  return new Response(res.body!.pipeThrough(new DecompressionStream('gzip'))).json();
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

/** The offline Pokédex pack and its download, which runs in the same queue as the guides'. */
import { DEX_VERSION, type DexPack, type DownloadTask, type HttpClient, downloadPokedex } from '@wutdo/core';
import { useSyncExternalStore } from 'react';
import { IndexedDbStateStore } from './idbStore';

const packs = new IndexedDbStateStore<DexPack & { key: string }>('dex:');

/** null until the stored pack has been looked up. */
let pack: DexPack | undefined | null = null;
const listeners = new Set<() => void>();
const setPack = (next?: DexPack) => { pack = next; listeners.forEach((listener) => listener()); };
void packs.get('pack').then((stored) => setPack(stored?.version === DEX_VERSION ? stored : undefined));

export const useDexPack = () => useSyncExternalStore((listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; }, () => pack);

export const dexDownload = (http: HttpClient): DownloadTask => ({
  provider: 'task', id: 'pokedex', title: 'Offline Pokédex',
  async run(progress) {
    const fresh = await downloadPokedex(http, (done, total) => progress(done, total, 'files'));
    await packs.put({ ...fresh, key: 'pack' });
    setPack(fresh);
  },
});

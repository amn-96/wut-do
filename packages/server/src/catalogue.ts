import { type Game, type GuideRef, PARSER_STAMPS, createProviders } from '@wutdo/core';
import type { createArchives } from './archives.js';
import type { createUpstream } from './upstream.js';

export interface CachedGuide {
  /** What `wh` calls it: `source/game-title`, with the site's guide id added to all but a game's main one when two would be alike. */
  name: string;
  ref: GuideRef;
  state: 'built' | 'outdated' | 'not built';
}

const slug = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/**
 * The guides the hub holds: those the cached search and index pages list whose first page is cached, plus everything already archived.
 * No site is contacted.
 */
export async function cachedGuides(upstream: ReturnType<typeof createUpstream>, archives: ReturnType<typeof createArchives>): Promise<CachedGuide[]> {
  const addresses = await upstream.cache.addresses();
  const listing = createProviders(upstream.cacheOnly(() => {}), { pageDelayMs: 0 });

  /** Whether the first thing downloading the guide would ask for is cached. */
  async function isCached(ref: GuideRef) {
    let first: Promise<boolean> | undefined;
    const probe = async (url: string, bytes: boolean): Promise<never> => {
      first ??= upstream.cacheOnly(() => {})[bytes ? 'getBytes' : 'get'](url).then(() => true, () => false);
      throw new Error('probe');
    };
    const provider = createProviders({ get: (url) => probe(url, false), getBytes: (url) => probe(url, true) }, { pageDelayMs: 0 }).find((known) => known.id === ref.provider)!;
    await provider.fetchGuide(ref).catch(() => {});
    // An image guide asks for nothing: the image is the guide.
    return first ?? upstream.cacheOnly(() => {}).getBytes(ref.url).then(() => true, () => false);
  }

  const refs = new Map<string, GuideRef>();
  for (const provider of listing) {
    const queries = provider.cachedQuery ? [...new Set(addresses.flatMap((address) => provider.cachedQuery!(address) ?? []))] : [''];
    const found: Game[] = [];
    for (const query of queries) found.push(...await provider.searchGames(query).catch(() => []));
    for (const game of new Map(found.map((known) => [known.id, known])).values()) {
      for (const ref of await provider.listGuides(game).catch(() => [])) {
        if (await isCached(ref)) refs.set(`${ref.provider}:${ref.id}`, { ...ref, gameTitle: ref.gameTitle ?? game.title });
      }
    }
  }
  const archived = new Map((await archives.list()).map((info) => [info.key, info]));
  for (const info of archived.values()) if (!refs.has(info.key)) refs.set(info.key, info.ref);

  const named = [...refs].map(([key, ref]) => ({ key, ref, name: `${ref.provider}/${slug(ref.gameTitle ?? ref.title)}` }));
  return named.map(({ key, ref, name }) => {
    const archive = archived.get(key);
    return {
      // A game's main guide keeps the plain name.
      name: !ref.primary && named.filter((other) => other.name === name).length > 1 ? `${name}-${slug(ref.id)}` : name,
      ref,
      state: !archive ? 'not built' : archive.parser === PARSER_STAMPS[ref.provider] ? 'built' : 'outdated',
    } satisfies CachedGuide;
  }).sort((a, b) => a.name.localeCompare(b.name));
}

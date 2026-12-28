import MiniSearch from 'minisearch';
import { rommSlugs } from '../providers/romm/platforms';
import type { ByteHttpClient } from '../types';
import { type BoxArtEntry, LIBRETRO_REPOS, plainTitle } from './boxartName';
import type { CoverArtSource } from './service';

/** Releases filed under another title, by `slug:plain title`. */
const ALIASES: Record<string, string> = { 'snes:final fantasy 6': 'final fantasy 3' };

const numbers = (title: string) => title.split(' ').filter((word) => /\d/.test(word)).sort().join();

function buildIndex(entries: BoxArtEntry[]) {
  const index = new MiniSearch({ fields: ['title'], storeFields: ['title', 'file'] });
  index.addAll(entries.map((entry, id) => {
    const [name, file] = typeof entry === 'string' ? [entry, entry] : entry;
    return { id, title: plainTitle(name), file };
  }));
  return index;
}

/**
 * Box art from libretro-thumbnails for the game's platform and title. `load` reads one platform's index, only when a game on
 * it is first looked up; `http` fetches the image.
 */
export function libretroArt(load: (slug: string) => Promise<BoxArtEntry[]>, http: ByteHttpClient): CoverArtSource {
  const indexes = new Map<string, Promise<MiniSearch>>();
  return {
    http,
    find: async (game) => {
      for (const slug of rommSlugs(game.platform)) {
        const repo = LIBRETRO_REPOS[slug];
        if (!repo) continue;
        if (!indexes.has(slug)) indexes.set(slug, load(slug).then(buildIndex));
        const title = plainTitle(game.title);
        const query = ALIASES[`${slug}:${title}`] ?? title;
        // Fuzzy on short words matches unrelated titles (Halo, Hall of Fame).
        const hits = (await indexes.get(slug)!).search(query, { combineWith: 'AND', fuzzy: (word) => (word.length > 5 ? 0.2 : false) })
          // A sequel number is never a typo.
          .filter((hit) => numbers(hit.title) === numbers(query))
          // One word is usually a series, and any entry in it would match.
          .filter((hit) => query.includes(' ') || hit.title === query);
        const rank = (hit: (typeof hits)[number]) => [Number(hit.title !== query), Number(/\(Japan\)/.test(hit.file)), hit.title.length] as const;
        const [best] = hits.sort((a, b) => {
          const [x, y] = [rank(a), rank(b)];
          return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
        });
        if (best) return `https://raw.githubusercontent.com/libretro-thumbnails/${repo}/HEAD/Named_Boxarts/${encodeURIComponent(best.file)}.png`;
      }
    },
  };
}

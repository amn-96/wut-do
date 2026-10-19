import type { Game, GuideRef } from '../../types';

const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '');

/**
 * Re-rank product-search rows for a query. Tiers: exact title, title starts with the query, title has every query word, rest.
 * Within the exact tier the earliest release comes first (the original platform: SNES before the DS/mobile ports); other tiers keep
 * the site's own order, which is its popularity sort.
 */
export function rankGames(games: Game[], query: string): Game[] {
  const q = norm(query);
  const words = q.split(' ').filter(Boolean);
  const year = (g: Game) => (g.year && /^\d{4}$/.test(g.year) ? Number(g.year) : Infinity);
  const tier = (g: Game) => {
    const t = norm(g.title);
    if (t === q) return 0;
    if (t.startsWith(q)) return 1;
    const tw = new Set(t.split(' '));
    return words.every((w) => tw.has(w)) ? 2 : 3;
  };
  return games
    .map((g, i) => ({ g, i, t: tier(g) }))
    .sort((a, b) => a.t - b.t || (a.t === 0 ? year(a.g) - year(b.g) : 0) || a.i - b.i)
    .map((x) => x.g);
}

const SECTION_WEIGHT: Record<string, number> = { 'full game guides': 40, 'in-depth guides': 10, 'foreign language guides': -10 };
const BADGE_WEIGHT: Array<[RegExp, number]> = [[/most recommended/i, 30], [/highest rated/i, 25], [/faq of the month/i, 10]];

/**
 * Score a guide from list-page signals only (no per-guide fetch): the site's own badges (Most Recommended, Highest Rated,
 * FAQ of the Month are user-vote derived), section (a full walkthrough beats a side list), size (capped, a proxy for
 * completeness), recency (tiebreaker) and platform match with the chosen game. GameFAQs shows no numeric rating or view count in the list.
 */
export function scoreGuide(g: Pick<GuideRef, 'section' | 'badges' | 'size' | 'updated' | 'platform'>, gamePlatform?: string): number {
  let s = SECTION_WEIGHT[g.section?.toLowerCase() ?? ''] ?? 0;
  for (const b of g.badges ?? []) s += BADGE_WEIGHT.find(([re]) => re.test(b))?.[1] ?? 0;
  const kb = Number(g.size?.match(/\d+/)?.[0] ?? 0);
  s += Math.min(kb, 500) / 50;
  const y = Number(g.updated?.match(/\d{4}$/)?.[0] ?? 0);
  if (y) s += Math.max(0, Math.min(y - 2000, 25)) / 5;
  if (gamePlatform && g.platform && gamePlatform.toLowerCase() === g.platform.toLowerCase()) s += 20;
  return Math.round(s * 10) / 10;
}

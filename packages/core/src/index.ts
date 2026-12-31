export * from './types';
export * from './http';
export * from './hub';
export * from './html';
export * from './ai';
export * from './localModels';
export { ENGINE_VERSION } from './engineFiles';
export * from './text/reflow';
export * from './text/toc';
export * from './text/search';
export * from './text/position';
export { GameFaqsProvider } from './providers/gamefaqs';
export { NeoseekerProvider } from './providers/neoseeker';
export { ZeldaDungeonProvider } from './providers/zeldadungeon';
export { PixelGuidesProvider } from './providers/pixelguides';
export { BulbapediaProvider, bulbapediaSpecies } from './providers/bulbapedia';
export { PAPER_INK, TYPE_COLOURS } from './providers/bulbapedia/style';
export * from './providers/retroachievements';
export * from './providers/retroachievements/guides';
export * from './providers/romm';
export { SteamProvider } from './providers/steam';
export { POKEDEX_REF, PokedexProvider } from './providers/pokedex';
export { PARSER_STAMPS } from './providers/stamps';
export * from './content/store';
export * from './content/service';
export * from './content/boxart';
export * from './content/boxartName';
export * from './content/assets';
export * from './content/images';
export * from './content/game';
export * from './content/backup';
export * from './content/sync';
export * from './content/binaryJson';
export * from './content/archive';
export * from './content/view';

import type { GuideProvider, HttpClient } from './types';
import { GameFaqsProvider } from './providers/gamefaqs';
import { NeoseekerProvider } from './providers/neoseeker';
import { ZeldaDungeonProvider } from './providers/zeldadungeon';
import { PixelGuidesProvider } from './providers/pixelguides';
import { BulbapediaProvider } from './providers/bulbapedia';
import { RetroAchievementsGuideProvider } from './providers/retroachievements/guides';
import { SteamProvider } from './providers/steam';
import { PokedexProvider } from './providers/pokedex';

/** Registry of site folders. Add a new site here and nowhere else. */
/** `pageDelayMs` overrides each site's pause between requests, for a client that only reads a cache. */
export function createProviders(http: HttpClient, opts: { pageDelayMs?: number } = {}): GuideProvider[] {
  return [new GameFaqsProvider(http, opts), new NeoseekerProvider(http, opts), new ZeldaDungeonProvider(http, opts), new PixelGuidesProvider(http, opts), new BulbapediaProvider(http, opts), new RetroAchievementsGuideProvider(http), new SteamProvider(http), new PokedexProvider(http)];
}
export * from './browser';
export * from './content/htmlText';
export * from './content/section';
export * from './content/retrieval';
export * from './pokedex/build';
export * from './pokedex/query';

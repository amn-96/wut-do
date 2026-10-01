export * from './types';
export * from './http';
export * from './html';
export * from './ai';
export * from './text/reflow';
export * from './text/toc';
export { GameFaqsProvider } from './providers/gamefaqs';
export { NeoseekerProvider } from './providers/neoseeker';
export { ZeldaDungeonProvider } from './providers/zeldadungeon';
export * from './providers/retroachievements';

import type { GuideProvider, HttpClient } from './types';
import { GameFaqsProvider } from './providers/gamefaqs';
import { NeoseekerProvider } from './providers/neoseeker';
import { ZeldaDungeonProvider } from './providers/zeldadungeon';

export function createProviders(http: HttpClient): GuideProvider[] {
  return [new GameFaqsProvider(http), new NeoseekerProvider(http), new ZeldaDungeonProvider(http)];
}

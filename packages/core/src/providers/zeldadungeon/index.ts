import type { Game, GuideContent, GuideProvider, GuideRef, HttpClient } from '../../types';
import { ProviderError } from '../../types';

/**
 * STUB. Zelda Dungeon is a wiki, not a guide index: "search" is a game->wiki-root mapping and
 * "guides" are wiki pages. Best fit is opening it in the in-app WebView (with save-for-offline)
 * rather than scraping. The original app injects CSS fixes into the WebView for this site.
 */
export class ZeldaDungeonProvider implements GuideProvider {
  readonly id = 'zeldadungeon' as const;
  readonly name = 'Zelda Dungeon';
  constructor(private http: HttpClient) {}
  searchGames(_query: string): Promise<Game[]> { return this.todo(); }
  listGuides(_game: Game): Promise<GuideRef[]> { return this.todo(); }
  fetchGuide(_ref: GuideRef): Promise<GuideContent> { return this.todo(); }
  private todo(): never { throw new ProviderError(this.id, 'parse', 'not implemented'); }
}

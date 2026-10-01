import type { Game, GuideContent, GuideProvider, GuideRef, HttpClient } from '../types';
import { ProviderError } from '../types';

/**
 * STUB. Neoseeker has TXT guides and multi-page HTML walkthroughs.
 * Needs live fixtures before implementing (docs/FIXTURES.md). Multi-page HTML saving means:
 * fetch page 1, follow "next" links, inline images as data: URIs, concatenate into one document.
 */
export class NeoseekerProvider implements GuideProvider {
  readonly id = 'neoseeker' as const;
  readonly name = 'Neoseeker';
  constructor(private http: HttpClient) {}
  searchGames(_query: string): Promise<Game[]> { return this.todo(); }
  listGuides(_game: Game): Promise<GuideRef[]> { return this.todo(); }
  fetchGuide(_ref: GuideRef): Promise<GuideContent> { return this.todo(); }
  private todo(): never { throw new ProviderError(this.id, 'parse', 'not implemented'); }
}

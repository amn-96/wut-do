export type ProviderId = 'gamefaqs' | 'neoseeker' | 'zeldadungeon' | 'retroachievements' | 'youtube';

export interface HttpResponse {
  status: number;
  text: string;
  /** Final URL after redirects. */
  url: string;
}

/**
 * The single seam between core and the platform. Core never calls fetch directly.
 * - web dev:   ProxyHttpClient (server /api/v1/proxy, avoids CORS)
 * - Android:   Capacitor native HTTP (no CORS, device IP, passes Cloudflare more often)
 * - node/test: fetch
 */
export interface HttpClient {
  get(url: string, opts?: { headers?: Record<string, string> }): Promise<HttpResponse>;
}

export interface Game {
  provider: ProviderId;
  /** Provider-scoped id. Opaque to callers. */
  id: string;
  title: string;
  platform?: string;
  url: string;
  /** Release year (or "TBA") when the site lists one. */
  year?: string;
}

export type GuideFormat = 'txt' | 'html' | 'pdf' | 'image' | 'video';

export interface GuideRef {
  provider: ProviderId;
  id: string;
  gameId: string;
  title: string;
  /** Stamped by ContentService so the offline list can group by game. */
  gameTitle?: string;
  author?: string;
  /** Optional listing metadata a UI can show. */
  platform?: string;
  section?: string;
  updated?: string;
  size?: string;
  format: GuideFormat;
  url: string;
  /** Ranking (optional, higher is better): provider-computed from listing signals; ContentService sorts by it and picks top guides. */
  score?: number;
  /** Site badges behind the score, e.g. "Most Recommended", "Highest Rated". */
  badges?: string[];
}

export type GuideContent =
  | { kind: 'txt'; text: string }
  | { kind: 'html'; html: string; baseUrl: string };

export interface GuideProvider {
  readonly id: ProviderId;
  readonly name: string;
  searchGames(query: string): Promise<Game[]>;
  listGuides(game: Game): Promise<GuideRef[]>;
  fetchGuide(ref: GuideRef): Promise<GuideContent>;
}

export class ProviderError extends Error {
  constructor(
    public provider: ProviderId,
    public code: 'blocked' | 'parse' | 'http' | 'config',
    message: string,
    public status?: number,
  ) {
    super(message);
  }
}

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

/** One page of a multi-page guide (e.g. a wiki walkthrough). `html` is cleaned and has absolute URLs. */
export interface GuidePage {
  title: string;
  url: string;
  html: string;
  /** TOC heading the page sits under ("Walkthrough", "Appendices"). */
  group?: string;
}

export type GuideContent =
  | { kind: 'txt'; text: string }
  /** Cleaned site HTML. Spoilers are marked `<span class="gs-spoiler">` so any reader can hide them. */
  | { kind: 'html'; html: string; baseUrl: string }
  /** Multi-page guide, pages in reading order. Downloaded and stored as one guide. */
  | { kind: 'pages'; pages: GuidePage[] };

export interface FetchGuideOptions {
  /** Multi-page guides report each page as it arrives. */
  onProgress?: (done: number, total: number) => void;
}

export interface GuideProvider {
  readonly id: ProviderId;
  readonly name: string;
  searchGames(query: string): Promise<Game[]>;
  listGuides(game: Game): Promise<GuideRef[]>;
  fetchGuide(ref: GuideRef, opts?: FetchGuideOptions): Promise<GuideContent>;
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

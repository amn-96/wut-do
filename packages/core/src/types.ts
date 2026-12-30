import type { ViewDoc } from './content/view';

export type ProviderId = 'gamefaqs' | 'neoseeker' | 'zeldadungeon' | 'pixelguides' | 'bulbapedia' | 'retroachievements' | 'steam' | 'youtube' | 'pokedex';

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
  /** Binary GET (images). Optional: without it guides are saved without their images and readers load them remotely. */
  getBytes?(url: string): Promise<BytesResponse>;
  /** While true, a hub client asks the hub to skip its cache, so a re-download gets the site's current pages. */
  fresh?: boolean;
}

/** A client that can also fetch images. */
export type ByteHttpClient = HttpClient & Required<Pick<HttpClient, 'getBytes'>>;

export interface BytesResponse {
  status: number;
  /** Media type from the response, e.g. "image/png". */
  type: string;
  bytes: Uint8Array;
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

export type GuideFormat = 'txt' | 'html' | 'pdf' | 'image' | 'video' | 'pokedex';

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
  /** The site's one main guide for the game; a UI may download it as soon as the game is picked. */
  primary?: boolean;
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
  /** A blocked page the user did not clear: saved as a placeholder so the rest downloads, refetched by `ContentService.retryPages`. */
  missing?: true;
}

/** One image of an image guide (a map or chart). `url` is the full-size image. */
export interface GuideImage {
  url: string;
  title?: string;
  width?: number;
  height?: number;
}

/** An image saved with a guide for offline reading, keyed by its original absolute URL. */
export interface SavedAsset {
  type: string;
  bytes: Uint8Array;
}

export type GuideContent = (
  | { kind: 'txt'; text: string }
  /** Cleaned site HTML. Spoilers are marked `<span class="gs-spoiler">` so any reader can hide them. */
  | { kind: 'html'; html: string; baseUrl: string }
  /** Multi-page guide, pages in reading order. Downloaded and stored as one guide. */
  | { kind: 'pages'; pages: GuidePage[] }
  /** Image guide (maps, charts): one or more full-size images. */
  | { kind: 'image'; images: GuideImage[] }
  /** The offline Pokédex; `sprites` are the image URLs saved with it. */
  | { kind: 'pokedex'; pack: DexPack; sprites: string[] }
) & {
  /** Images referenced by the guide, saved by ContentService (providers never set this). Missing ones load remotely. */
  assets?: Record<string, SavedAsset>;
};

export interface FetchGuideOptions {
  /** Multi-page guides report each page as it arrives; saving images reports per image. */
  onProgress?: (done: number, total: number, phase?: 'pages' | 'images') => void;
  /** Aborting it stops the download before anything is saved. */
  signal?: AbortSignal;
  /** Multi-page guides await this after each page, before pausing for the next, so the caller can fetch that page's images in between. */
  onPage?: (page: GuidePage) => Promise<void>;
}

/** The game's ids elsewhere, when the caller has them (from RomM). */
export interface KnownIds { steam?: number }

export interface GuideProvider {
  readonly id: ProviderId;
  readonly name: string;
  /** A download with an image missing fails instead of saving without it. */
  readonly allImages?: boolean;
  /** The search whose results the cached page at `address` holds. Sources that list every game for an empty search leave it out. */
  cachedQuery?(address: string): string | undefined;
  /** With an id in `known` that belongs to this site, just that game. */
  searchGames(query: string, known?: KnownIds): Promise<Game[]>;
  listGuides(game: Game): Promise<GuideRef[]>;
  fetchGuide(ref: GuideRef, opts?: FetchGuideOptions): Promise<GuideContent>;
  /** Absolute URL of the game's box/cover art on the site's game page, for the game one of its guides belongs to. Sites without art omit this. */
  fetchArtUrl?(ref: GuideRef): Promise<string | undefined>;
  /** Refetches one page of a multi-page guide, for pages a download skipped as blocked. Comes back `missing` if it is still blocked. */
  fetchPage?(ref: GuideRef, page: GuidePage): Promise<GuidePage>;
  /** Display-time adjustments to a guide this provider produced (its stylesheet, cleanup of older saves). Saved content is never rewritten. */
  view?(doc: ViewDoc): ViewDoc;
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

export interface DexForm {
  /** PokeAPI's form identifier, such as `mega-x` or `alola`. */
  id: string;
  /** Empty for the species' default form, else the form's name. */
  label: string;
  /** Version group the form first appeared in. */
  since: number;
  /** Some species evolves from this form in particular. */
  evolves?: boolean;
  /** HP, Attack, Defense, Sp. Atk, Sp. Def, Speed as of the latest games. */
  stats: number[];
  types: number[];
  /** [slot, ability id, hidden]. */
  abilities: Array<[number, number, boolean]>;
  /** Older values; each applies up to and including its generation. Stat id 9 is Gen 1's Special, ability id 0 an empty slot. */
  past: { stats: Array<[gen: number, stat: number, value: number]>; types: Array<[gen: number, types: number[]]>; abilities: Array<[gen: number, slot: number, ability: number, hidden: boolean]> };
}

export interface DexEvolution {
  group: number;
  isDefault: boolean;
  /** Regional form the method belongs to; empty for the ordinary one. */
  form: string;
  trigger: number;
  holdsItem: boolean;
  /** `{friendship}` stands for the threshold, which differs by generation. */
  method: string;
}

export interface DexSpecies {
  id: number;
  name: string;
  chain: number;
  from?: number;
  forms: DexForm[];
  evolutions: DexEvolution[];
  /** A data URL; added by the app from the saved sprite, not the builder. */
  sprite?: string;
}

export interface DexPack {
  version: string;
  /** Release order of each version group. */
  groupOrder: Record<number, number>;
  types: Record<number, string>;
  abilities: Record<number, string>;
  species: DexSpecies[];
  /** Species numbers in the Hisui Pokédex, and in Z-A's Lumiose and Hyperspace ones. */
  hisui: number[];
  za: number[];
}

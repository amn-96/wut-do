import type { RaGameProgress } from '../providers/retroachievements';
import type { GuideRef, ProviderId, SavedAsset } from '../types';

/** A spot in a guide: the source line for text guides, page index plus fraction scrolled through it for site HTML. */
export interface ReadingPosition { line?: number; page?: number; frac?: number }

export interface Bookmark {
  id: string;
  /** Nearest heading at the spot ("2-O: Magus' Castle", page title), or a line/percent fallback. */
  label: string;
  pos: ReadingPosition;
  createdAt: number;
}

/** What the user made in a guide: kept after a delete, carried in backups and synced through the hub. A new field also needs a rule in `content/sync.ts`. */
export interface ReadingState {
  lastReadAt?: number;
  position?: ReadingPosition;
  /** Text guides: rewrap instead of as authored. */
  reflow?: boolean;
  bookmarks: Bookmark[];
  summaries?: SavedSummary[];
  searches?: SavedSearch[];
}

/** A downloaded guide and the user's reading state in it. The body lives in `GuideStore`, keyed by `key` (`<provider>:<guide id>`). */
export interface SavedGuide extends ReadingState {
  key: string;
  ref: GuideRef;
  savedAt: number;
  bytes: number;
  /** The part of `bytes` that is images. */
  imageBytes?: number;
  /** Image URLs the last download could not save; `ContentService.retryImages` refetches just these. */
  failedImages?: string[];
  /** Pages the last download skipped as blocked; `ContentService.retryPages` refetches just these. */
  missingPages?: number;
  /** `PARSER_STAMPS` entry of the code that parsed it, carried into its hub archive. */
  parser?: string;
}

/** A saved AI summary of one part of a guide. `reply` is the model's answer as received; `linked` are its key items that appear word for word in the section, so the reader can link them to the guide. */
export interface SavedSummary {
  id: string;
  /** The section it was for (a contents entry or page title), or the guide's title when it has none. */
  title: string;
  reply: string;
  linked: string[];
  /** Where the reader was, so the summary can be regenerated for the same spot. */
  pos: ReadingPosition;
  createdAt: number;
}

/** Where an answer came from: enough to show the passage and jump to it without the guide's embeddings. */
export interface SavedPassage {
  /** What the answer calls it, as in "[2]". Missing on answers saved before 0.2.0, whose numbers cannot be traced. */
  n?: number;
  heading: string;
  snippet: string;
  pos: ReadingPosition;
  /** Site HTML: words at the spot for find to land on, since `pos.frac` is only a guess there. */
  quote?: string;
  /** The answer cites it. */
  used: boolean;
}

/** A question asked about a guide, with its answer. */
export interface SavedSearch {
  id: string;
  question: string;
  answer: string;
  passages: SavedPassage[];
  createdAt: number;
}

/** Most AI entries kept per guide, summaries and searches together. */
export const MAX_AI_ENTRIES = 75;

/** `state` without its oldest AI entries past the limit. */
export function capAiEntries<T extends ReadingState>(state: T): T {
  const entries = [...(state.summaries ?? []), ...(state.searches ?? [])];
  if (entries.length <= MAX_AI_ENTRIES) return state;
  // Ties go by id, so every device drops the same ones.
  const kept = new Set(entries.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1)).slice(0, MAX_AI_ENTRIES));
  return { ...state, summaries: state.summaries?.filter((entry) => kept.has(entry)), searches: state.searches?.filter((entry) => kept.has(entry)) };
}

export interface GameSource { provider: ProviderId; gameId: string }

/** Where saved art came from, best first; 'cover' is RomM. Unset: a guide site's. Art is replaced only by a source above its own. */
export const ART_SOURCES = ['cover', 'steamgriddb', 'retroachievements', 'libretro'] as const;
export type ArtSource = (typeof ART_SOURCES)[number];

/**
 * Everything the app knows about one game; the unit of the library, of export/import and of the home grid. Small (no guide
 * bodies), so it is loaded whole and saved whole.
 */
export interface GameRecord {
  /** `gameKey` of the first source. */
  key: string;
  title: string;
  platform?: string;
  /** The game's ids on each site it was found on. */
  sources: GameSource[];
  /** Cover art: where it came from and/or the saved image. Empty until art is scraped. */
  art?: {
    url?: string; image?: SavedAsset; /** `image` has been through `shrinkArt`; unset on art an older version saved full size. */ small?: boolean;
    source?: ArtSource;
  };
  meta: { year?: string };
  guides: SavedGuide[];
  /** Key of the guide read last; resuming opens it at its `position`. */
  lastGuide?: string;
  pinned: boolean;
  finished: boolean;
  /** The game on RetroAchievements and the progress last loaded from it, shown while offline. */
  achievements?: RaGameProgress;
}

/** Persistence seam for small records keyed by `key`: game records, kept notes (web: IndexedDB). */
export interface RecordStore<T extends { key: string }> {
  all(): Promise<T[]>;
  put(record: T): Promise<void>;
  remove(key: string): Promise<void>;
}

export class MemoryRecordStore<T extends { key: string }> implements RecordStore<T> {
  private m = new Map<string, T>();
  async all() { return structuredClone([...this.m.values()]); }
  async put(r: T) { this.m.set(r.key, structuredClone(r)); }
  async remove(key: string) { this.m.delete(key); }
}

/** A guide's reading state, kept after the guide is deleted so downloading it again brings it back. */
export type GuideNotes = ReadingState & { key: string };

export const gameKey = (ref: Pick<GuideRef, 'provider' | 'gameId'>) => `${ref.provider}:${ref.gameId}`;

export const newGame = (ref: GuideRef): GameRecord => ({
  key: gameKey(ref), title: ref.gameTitle ?? ref.gameId, platform: ref.platform, sources: [{ provider: ref.provider, gameId: ref.gameId }],
  meta: {}, guides: [], pinned: false, finished: false,
});

/** Library filter rule: case-insensitive substring of the game title. */
export const matchesGame = (title: string, filter: string) => title.toLowerCase().includes(filter.trim().toLowerCase());

export interface LibraryGame extends GameRecord {
  /** Most recent of the guides' last-read (or saved, if never opened) times. */
  lastActivity: number;
}

/** Key of the guide read last, if any was. */
export const lastRead = (guides: SavedGuide[]): string | undefined => guides.filter((g) => g.lastReadAt).sort((a, b) => b.lastReadAt! - a.lastReadAt!)[0]?.key;

const recent = (g: SavedGuide) => g.lastReadAt ?? g.savedAt;

/**
 * Games that have saved guides. Pinned games first, then by most recent reading. Guides within a game: last read first.
 * `filter` matches the game title; content search stays inside a guide.
 */
export function groupLibrary(games: GameRecord[], filter = ''): LibraryGame[] {
  return games
    .filter((g) => g.guides.length > 0 && matchesGame(g.title, filter))
    .map((g) => ({ ...g, guides: [...g.guides].sort((a, b) => recent(b) - recent(a)), lastActivity: Math.max(...g.guides.map(recent)) }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActivity - a.lastActivity);
}

/** The guide tapping a game opens: the one read last, else the most recently saved or read. Expects `groupLibrary` ordering. */
export const resumeGuide = (g: LibraryGame): SavedGuide => g.guides.find((x) => x.key === g.lastGuide) ?? g.guides[0]!;

import type { GuideRef, ProviderId } from '../types';
import type { LibraryEntry } from './store';

/** A spot in a guide: the source line for text guides, page index plus fraction scrolled through it for site HTML. */
export interface ReadingPosition { line?: number; page?: number; frac?: number }

export interface Bookmark {
  id: string;
  /** Nearest heading at the spot ("2-O: Magus' Castle", page title), or a line/percent fallback. */
  label: string;
  pos: ReadingPosition;
  createdAt: number;
}

/** Per-user library state that is not guide content. Small, so it is loaded and saved as one document. */
export interface Shelf {
  /** Game keys (`gameKey`). */
  pinned: string[];
  finished: string[];
  /** Guide key -> last time the guide was opened. */
  lastRead: Record<string, number>;
  bookmarks: Record<string, Bookmark[]>;
}

/** Persistence seam for the shelf (web: IndexedDB next to the guides; Android: same database as the guide store). */
export interface ShelfStore {
  load(): Promise<Partial<Shelf> | undefined>;
  save(shelf: Shelf): Promise<void>;
}

export class MemoryShelfStore implements ShelfStore {
  private s?: Shelf;
  async load() { return this.s && structuredClone(this.s); }
  async save(s: Shelf) { this.s = structuredClone(s); }
}

export const emptyShelf = (s: Partial<Shelf> = {}): Shelf => ({ pinned: [], finished: [], lastRead: {}, bookmarks: {}, ...s });

/** Library filter rule: case-insensitive substring of the game title. */
export const matchesGame = (title: string, filter: string) => title.toLowerCase().includes(filter.trim().toLowerCase());

export const gameKey = (ref: Pick<GuideRef, 'provider' | 'gameId'>) => `${ref.provider}:${ref.gameId}`;

export interface LibraryGuide extends LibraryEntry { lastReadAt?: number; bookmarks: number }

export interface LibraryGame {
  key: string;
  title: string;
  provider: ProviderId;
  pinned: boolean;
  finished: boolean;
  /** Most recent of the guides' last-read (or saved, if never opened) times. */
  lastActivity: number;
  guides: LibraryGuide[];
}

/**
 * Saved guides grouped by game. Pinned games first, then by most recent reading. Guides within a game: last read first.
 * `filter` matches the game title (case-insensitive substring); content search stays inside a guide.
 */
export function groupLibrary(entries: LibraryEntry[], shelf: Shelf, filter = ''): LibraryGame[] {
  const games = new Map<string, LibraryGame>();
  for (const e of entries) {
    const k = gameKey(e.ref);
    const title = e.ref.gameTitle ?? e.ref.gameId;
    if (!matchesGame(title, filter)) continue;
    const g = games.get(k) ?? { key: k, title, provider: e.ref.provider, pinned: shelf.pinned.includes(k), finished: shelf.finished.includes(k), lastActivity: 0, guides: [] };
    const lastReadAt = shelf.lastRead[e.key];
    g.guides.push({ ...e, lastReadAt, bookmarks: shelf.bookmarks[e.key]?.length ?? 0 });
    g.lastActivity = Math.max(g.lastActivity, lastReadAt ?? e.savedAt);
    games.set(k, g);
  }
  const recent = (x: LibraryGuide) => x.lastReadAt ?? x.savedAt;
  for (const g of games.values()) g.guides.sort((a, b) => recent(b) - recent(a));
  return [...games.values()].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.lastActivity - a.lastActivity);
}

import type { GuideContent } from '../types';
import { type Bookmark, type GameRecord, type ReadingPosition, type SavedGuide, gameKey, newGame } from './game';

/**
 * One file holding whole games: their records and guide bodies with images. Settings are never part of it, so credentials (AI key,
 * RetroAchievements key) cannot leak into a backup.
 */
export interface Backup {
  format: 'wutdo-backup';
  version: 1;
  exportedAt: number;
  games: Array<{ game: GameRecord; content: Record<string, GuideContent> }>;
}

const B64 = '$b64';
const toBase64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

const fromBase64 = (b64: string) => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

/** JSON with binary (guide images, art) embedded as base64. */
export const toBinaryJson = (value: unknown) =>
  // `v` is after toJSON, which turns a Node Buffer into a number array, so test the raw value.
  JSON.stringify(value, function (this: Record<string, unknown>, k, v) { const raw = this[k]; return raw instanceof Uint8Array ? { [B64]: toBase64(raw) } : v; });
export const fromBinaryJson = (text: string) => JSON.parse(text, (_k, v) => (v && typeof v === 'object' && B64 in v ? fromBase64(v[B64]) : v));

export const serializeBackup = (backup: Backup) => toBinaryJson(backup);

export function parseBackup(text: string): Backup {
  const backup = fromBinaryJson(text);
  // Files exported before the rename say 'guide-shelf-backup'.
  if (!['wutdo-backup', 'game-guide-duo-backup', 'guide-shelf-backup'].includes(backup?.format) || backup.version !== 1) throw new Error('Not a WutDo backup file');
  return backup;
}

const unionById = <T extends { id: string }>(a: T[], b: T[]) => [...new Map([...a, ...b].map((x) => [x.id, x])).values()];

/** Same guide on both sides: newest download wins the copy, most recently read wins the reading state, bookmarks and summaries are unioned. */
function mergeGuide(mine: SavedGuide, theirs: SavedGuide): SavedGuide {
  const copy = theirs.savedAt > mine.savedAt ? theirs : mine;
  const read = (theirs.lastReadAt ?? 0) > (mine.lastReadAt ?? 0) ? theirs : mine;
  return { ...copy, lastReadAt: read.lastReadAt, position: read.position, reflow: read.reflow, bookmarks: unionById(mine.bookmarks, theirs.bookmarks), summaries: unionById(mine.summaries ?? [], theirs.summaries ?? []) };
}

/**
 * Import rule for a game that already exists (same key): merge, never drop. Guides are unioned (see `mergeGuide`), pinned and finished
 * are kept if either side has them, `lastGuide` follows the most recently read guide, and the title, art, metadata and achievements
 * stay as they are here unless empty.
 */
export function mergeGame(mine: GameRecord, theirs: GameRecord): GameRecord {
  const guides = new Map(mine.guides.map((g) => [g.key, g]));
  for (const g of theirs.guides) guides.set(g.key, guides.has(g.key) ? mergeGuide(guides.get(g.key)!, g) : g);
  const merged = [...guides.values()];
  const lastRead = merged.filter((g) => g.lastReadAt).sort((a, b) => b.lastReadAt! - a.lastReadAt!)[0];
  return {
    ...mine,
    platform: mine.platform ?? theirs.platform,
    sources: [...new Map([...mine.sources, ...theirs.sources].map((s) => [`${s.provider}:${s.gameId}`, s])).values()],
    art: mine.art ?? theirs.art,
    meta: { ...theirs.meta, ...mine.meta },
    achievements: mine.achievements ?? theirs.achievements,
    guides: merged,
    lastGuide: lastRead?.key ?? mine.lastGuide ?? theirs.lastGuide,
    pinned: mine.pinned || theirs.pinned,
    finished: mine.finished || theirs.finished,
  };
}

/** What the app kept before game records: the guide list, the shelf document and the per-device localStorage maps. */
export interface LegacyData {
  guides: Array<Pick<SavedGuide, 'key' | 'ref' | 'savedAt' | 'bytes'>>;
  shelf: { pinned?: string[]; finished?: string[]; lastRead?: Record<string, number>; bookmarks?: Record<string, Bookmark[]> };
  positions: Record<string, ReadingPosition>;
  reflow: Record<string, boolean>;
}

export function gamesFromLegacy({ guides, shelf, positions, reflow }: LegacyData): GameRecord[] {
  const games = new Map<string, GameRecord>();
  for (const g of guides) {
    const key = gameKey(g.ref);
    const game = games.get(key) ?? { ...newGame(g.ref), pinned: !!shelf.pinned?.includes(key), finished: !!shelf.finished?.includes(key) };
    game.guides.push({ ...g, lastReadAt: shelf.lastRead?.[g.key], position: positions[g.key], reflow: reflow[g.key], bookmarks: shelf.bookmarks?.[g.key] ?? [] });
    games.set(key, game);
  }
  for (const game of games.values()) game.lastGuide = game.guides.filter((g) => g.lastReadAt).sort((a, b) => b.lastReadAt! - a.lastReadAt!)[0]?.key;
  return [...games.values()];
}

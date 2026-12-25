import type { HttpClient } from '../../types';
import { normalizeRommName, rommSlugs } from '../romm';

const BASE = 'https://retroachievements.org/API';
const MEDIA = 'https://media.retroachievements.org';
/** What RA returns for a game nobody has uploaded box art for. */
const NO_IMAGE = '/Images/000002.png';

export interface RaCredentials { username: string; apiKey: string }

export interface RaAchievement {
  id: number;
  title: string;
  description: string;
  points: number;
  type: 'progression' | 'win_condition' | 'missable' | null;
  badgeUrl: string;
  earned: boolean;
  earnedAt?: string;
}

export interface RaConsole { id: number; name: string; slug: string }

/** RetroAchievements console ids, keyed by the platform slugs `rommSlugs` resolves site labels to. */
export const RA_CONSOLES: RaConsole[] = ([
  [7, 'NES', 'nes'], [3, 'SNES', 'snes'], [2, 'Nintendo 64', 'n64'], [16, 'GameCube', 'ngc'], [19, 'Wii', 'wii'],
  [4, 'Game Boy', 'gb'], [6, 'Game Boy Color', 'gbc'], [5, 'Game Boy Advance', 'gba'], [18, 'Nintendo DS', 'nds'], [62, 'Nintendo 3DS', '3ds'],
  [11, 'Master System', 'sms'], [1, 'Genesis / Mega Drive', 'genesis'], [9, 'Sega CD', 'segacd'], [15, 'Game Gear', 'gamegear'], [39, 'Saturn', 'saturn'], [40, 'Dreamcast', 'dc'],
  [12, 'PlayStation', 'psx'], [21, 'PlayStation 2', 'ps2'], [41, 'PSP', 'psp'], [8, 'PC Engine', 'tg16'], [14, 'Neo Geo Pocket', 'ngp'], [27, 'Arcade', 'arcade'],
] as const).map(([id, name, slug]) => ({ id, name, slug }));

export const raConsoles = (platform: string | undefined): RaConsole[] => {
  const slugs = rommSlugs(platform);
  return RA_CONSOLES.filter((c) => slugs.includes(c.slug));
};

/** Where a game with no platform can be, for the Nintendo series Zelda Dungeon covers. */
const NINTENDO = RA_CONSOLES.filter((c) => ['nes', 'snes', 'n64', 'ngc', 'wii', 'gb', 'gbc', 'gba', 'nds'].includes(c.slug));

export interface RaGame { id: number; title: string }

/** RA writes "Pokémon" with the accent and lists alternate names after "|"; guide sites do neither. */
export const raNames = (title: string) => title.split('|').map((name) => normalizeRommName(name.normalize('NFD').replace(/\p{M}/gu, '')));

/** The one game whose name is `title`; undefined when none or several are, so the user picks. */
export const matchRaGame = (games: RaGame[], title: string): RaGame | undefined => {
  const [want] = raNames(title);
  const found = games.filter((g) => raNames(g.title).includes(want!));
  return found.length === 1 ? found[0] : undefined;
};

export interface RaGameProgress {
  gameId: number;
  title: string;
  consoleName: string;
  imageIcon: string;
  numAchievements: number;
  numAwarded: number;
  achievements: RaAchievement[];
}

/** Documented API: https://api-docs.retroachievements.org/ . User-provided key, never leaves the device/server config. */
export class RetroAchievementsClient {
  private gameLists = new Map<number, Promise<RaGame[]>>();
  constructor(private http: HttpClient, private creds: RaCredentials) {}

  private async call<T>(endpoint: string, params: Record<string, string | number>): Promise<T> {
    const qs = new URLSearchParams({ z: this.creds.username, y: this.creds.apiKey, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
    const res = await this.http.get(`${BASE}/${endpoint}.php?${qs}`);
    if (res.status === 401) throw new Error('RetroAchievements: invalid username or API key');
    if (res.status >= 400) throw new Error(`RetroAchievements: HTTP ${res.status}`);
    return JSON.parse(res.text) as T;
  }

  async gameProgress(gameId: number): Promise<RaGameProgress> {
    const r = await this.call<any>('API_GetGameInfoAndUserProgress', { g: gameId, u: this.creds.username });
    const achievements: RaAchievement[] = Object.values<any>(r.Achievements ?? {}).sort((a, b) => Number(a.DisplayOrder) - Number(b.DisplayOrder) || Number(a.ID) - Number(b.ID)).map((a) => {
      const earnedAt: string | undefined = a.DateEarnedHardcore ?? a.DateEarned;
      return {
        id: Number(a.ID),
        title: a.Title,
        description: a.Description,
        points: Number(a.Points),
        type: a.type ?? null,
        badgeUrl: `${MEDIA}/Badge/${a.BadgeName}${earnedAt ? '' : '_lock'}.png`,
        earned: !!earnedAt,
        earnedAt,
      };
    });
    return {
      gameId,
      title: r.Title,
      consoleName: r.ConsoleName,
      imageIcon: `${MEDIA}${r.ImageIcon}`,
      numAchievements: Number(r.NumAchievements),
      numAwarded: Number(r.NumAwardedToUser),
      achievements,
    };
  }

  /** Rejects when the username or key is wrong. */
  async checkLogin(): Promise<void> {
    await this.call('API_GetUserProfile', { u: this.creds.username });
  }

  /** Search is not an official endpoint; list a console's games (those with achievements) and filter client-side. */
  gamesForConsole(consoleId: number): Promise<RaGame[]> {
    let list = this.gameLists.get(consoleId);
    if (!list) {
      list = this.call<any[]>('API_GetGameList', { i: consoleId, f: 1 }).then((r) => r.map((g) => ({ id: Number(g.ID), title: g.Title })));
      list.catch(() => this.gameLists.delete(consoleId));
      this.gameLists.set(consoleId, list);
    }
    return list;
  }

  /** The library game's RA id: the one it already carries, else the single name match on its platform's consoles. */
  async findGameId(game: { title: string; platform?: string; sources: { provider: string; gameId: string }[]; achievements?: { gameId: number } }): Promise<number | undefined> {
    // a game found through the RetroAchievements source already carries its RA id
    const known = game.achievements?.gameId ?? game.sources.find((s) => s.provider === 'retroachievements')?.gameId;
    if (known) return Number(known);
    // Zelda Dungeon lists no platform and leaves the series out of its titles
    const zelda = game.sources.some((s) => s.provider === 'zeldadungeon');
    const consoles = zelda && !game.platform ? NINTENDO : raConsoles(game.platform);
    const games = (await Promise.all(consoles.map((c) => this.gamesForConsole(c.id)))).flat();
    return (matchRaGame(games, game.title) ?? (zelda ? matchRaGame(games, `The Legend of Zelda: ${game.title}`) : undefined))?.id;
  }

  async boxArtUrl(gameId: number): Promise<string | undefined> {
    const { ImageBoxArt } = await this.call<{ ImageBoxArt?: string }>('API_GetGame', { i: gameId });
    return ImageBoxArt && ImageBoxArt !== NO_IMAGE ? `${MEDIA}${ImageBoxArt}` : undefined;
  }
}

import type { HttpClient } from '../../types';

const BASE = 'https://retroachievements.org/API';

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
    const achievements: RaAchievement[] = Object.values<any>(r.Achievements ?? {}).map((a) => ({
      id: Number(a.ID),
      title: a.Title,
      description: a.Description,
      points: Number(a.Points),
      type: a.type ?? null,
      badgeUrl: `https://media.retroachievements.org/Badge/${a.BadgeName}.png`,
      earned: Boolean(a.DateEarned || a.DateEarnedHardcore),
      earnedAt: a.DateEarnedHardcore ?? a.DateEarned,
    }));
    return {
      gameId,
      title: r.Title,
      consoleName: r.ConsoleName,
      imageIcon: `https://media.retroachievements.org${r.ImageIcon}`,
      numAchievements: Number(r.NumAchievements),
      numAwarded: Number(r.NumAwardedToUser),
      achievements,
    };
  }

  /** Search is not an official endpoint; list a console's games and filter client-side. */
  async gamesForConsole(consoleId: number): Promise<{ id: number; title: string }[]> {
    const r = await this.call<any[]>('API_GetGameList', { i: consoleId });
    return r.map((g) => ({ id: Number(g.ID), title: g.Title }));
  }
}

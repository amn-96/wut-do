import { Capacitor } from '@capacitor/core';
import type { ArtProvider, Backend } from '@wutdo/core';
import { useEffect, useState } from 'react';
import type { HubAddress } from './hubLink';
import type { PageMode } from './PagedReader';
import { FALLBACK_SEED, type PaletteId } from './palette';

export type HomeSort = 'recent' | 'title';

export interface Settings {
  serverUrl: string;
  /** Offline Mode: nothing is sent to the hub. */
  offlineMode: boolean;
  /** Bearer key of the paired hub. Never part of a backup (those hold games only). */
  serverApiKey: string;
  /**
   * App only. Auto: through the hub when one is set and reachable, else on the device. On device: never the hub, except guides picked
   * from its list. Server only: always the hub. Auto and server only use the hub's archives first and have it archive what they fetch.
   */
  fetchMode: 'auto' | 'device' | 'server';
  /** Skips the caveats popup when switching to on-device fetching. */
  hideDeviceWarning: boolean;
  /** OpenAI-compatible endpoint. URL, key and model are required; servers that take no key accept any placeholder such as "noop". */
  /** `hub` is set on the hub's own account: requests go through that hub while it answers. */
  ai: { baseUrl: string; apiKey: string; model: string; /** On the same server; guide search needs it, summaries do not. */ embeddingModel?: string; hub?: HubAddress };
  /** On-device embedding (Android): whether guide search prefers it to the server, and what it runs on. */
  localAi: { search: 'server' | 'device'; backend: Backend };
  /** The instruction a summary is asked against, edited in Settings for tuning; null keeps the built-in one. */
  aiSummaryPrompt: string | null;
  /** Most guide text a summary request carries, in characters (~4 per token); size it to the model's context window. */
  aiMaxChars: number;
  /** Use the integration accounts the paired hub handed out instead of the ones below. */
  hubCredentials: boolean;
  /** Keeps `ai` below in use while `hubCredentials` is on. */
  ownAi: boolean;
  /** RomM server, its Bearer token (pasted or from pairing) and this install's id for RomM's device list. Never part of a backup. */
  romm: { url: string; token: string };
  /** RetroAchievements login: username and web API key. Never part of a backup. */
  ra: { username: string; apiKey: string };
  sgdb: { apiKey: string };
  artOff: ArtProvider[];
  /** Order of the home grid; pinned games lead in both. */
  homeSort: HomeSort;
  /** The game the Pokédex shows, an id of `DEX_GAMES`. */
  dexGame: string;
  fontSize: number;
  /** Reader side margin in px, so text clears the screen edge on devices without a black bezel. */
  readerMargin: number;
  /** Multi-page guides: one page at a time from a contents list, or all pages as one scroll. */
  pageMode: PageMode;
  theme: 'dark' | 'light' | 'system';
  palette: PaletteId;
  /** Seed of the Custom palette, `#rrggbb`. */
  customColor: string;
  /** Drops blur, translucency and shadows. */
  lowPerf: boolean;
  readerTheme: 'paper' | 'grey' | 'oled';
  readerBar: 'auto' | 'always' | 'hide';
  reduceMotion: boolean;
  /** Which edge the reader's scrollbar sits on. */
  scrollbarSide: 'left' | 'right';
  /** Window brightness while reading, 0.02-1; null leaves the system brightness alone. */
  brightness: number | null;
  /** OLED burn-in protection: seconds without input until reader chrome hides / the screen dims. 0 = never. */
  chromeHideSec: number;
  dimSec: number;
}

/** Settings a hub fills in for the integrations it has. */
export type HubAccounts = Partial<Pick<Settings, 'romm' | 'ra' | 'sgdb' | 'ai'>>;

export const aiConfigured = (s: Settings) => !!(s.ai.baseUrl && s.ai.apiKey && s.ai.model);

export const FONT_MIN = 10, FONT_MAX = 28;
export const MARGIN_MAX = 48, MARGIN_STEP = 4;

/** Reader default text size; also the size at which a plain-text guide's 80 columns fill the width. */
export const DEFAULT_FONT = 17;

const DEFAULTS: Settings = {
  // In a browser: the host the UI was served from, so it works from other LAN devices. In the app the page origin is the app itself.
  serverUrl: Capacitor.isNativePlatform() ? '' : `http://${location.hostname}:8787`,
  serverApiKey: '',
  offlineMode: false,
  fetchMode: 'auto',
  hideDeviceWarning: false,
  ai: { baseUrl: '', apiKey: '', model: '' },
  localAi: { search: 'server', backend: 'npu' },
  aiSummaryPrompt: null,
  aiMaxChars: 24000,
  hubCredentials: true,
  ownAi: false,
  romm: { url: '', token: '' },
  ra: { username: '', apiKey: '' },
  sgdb: { apiKey: '' },
  artOff: [],
  homeSort: 'recent',
  dexGame: 'pt',
  fontSize: DEFAULT_FONT,
  readerMargin: 8,
  pageMode: 'contents',
  theme: 'system',
  palette: 'dynamic',
  customColor: FALLBACK_SEED,
  lowPerf: false,
  readerTheme: 'grey',
  readerBar: 'auto',
  reduceMotion: false,
  scrollbarSide: 'right',
  brightness: null,
  chromeHideSec: 10,
  dimSec: 60,
};

/** Phone keyboards capitalize the first letter ("Https://..."); URL schemes are case-insensitive but only lowercase reads right. */
export const normalizeServerUrl = (url: string) => url.trim().replace(/^[a-z][a-z0-9+.-]*(?=:\/\/)/i, (scheme) => scheme.toLowerCase());

const KEY = 'wutdo.settings';
/** Reader themes saved before Paper / Grey / OLED. */
const RENAMED_READER_THEMES: Record<string, Settings['readerTheme']> = { app: 'grey', black: 'oled', sepia: 'paper' };

export function useSettings() {
  const [s, setS] = useState<Settings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}');
      // Credentials entered before this setting existed stay in use.
      const hubCredentials = saved.hubCredentials ?? !(saved.romm?.token || saved.ra?.apiKey || saved.ai?.apiKey);
      return { ...DEFAULTS, ...saved, hubCredentials, scrollbarSide: saved.scrollbarSide ?? saved.panelSide ?? DEFAULTS.scrollbarSide, serverUrl: normalizeServerUrl(saved.serverUrl ?? DEFAULTS.serverUrl), readerTheme: RENAMED_READER_THEMES[saved.readerTheme] ?? saved.readerTheme ?? DEFAULTS.readerTheme };
    } catch { return DEFAULTS; }
  });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }, [s]);
  return [s, setS] as const;
}

import { Capacitor } from '@capacitor/core';
import { useEffect, useState } from 'react';
import type { PageMode } from './PagedReader';

export interface Settings {
  serverUrl: string;
  ai: { baseUrl: string; apiKey: string; model: string };
  ra: { username: string; apiKey: string };
  fontSize: number;
  /** Multi-page guides: one page at a time from a contents list, or all pages as one scroll. */
  pageMode: PageMode;
  theme: 'dark' | 'light' | 'system';
  seed: keyof typeof SEED_HUES;
  readerTheme: 'app' | 'black' | 'sepia';
  readerBar: 'auto' | 'always' | 'hide';
  reduceMotion: boolean;
}

/** Hue of each preset color seed; amber is the stylesheet default. */
export const SEED_HUES = { amber: null, 'blue-grey': 205, green: 140, rose: 340, violet: 270 } as const;

/** Reader default text size; also the size at which a plain-text guide's 80 columns fill the width. */
export const DEFAULT_FONT = 17;

const DEFAULTS: Settings = {
  // In a browser: the host the UI was served from, so it works from other LAN devices. In the app the page origin is the app itself.
  serverUrl: Capacitor.isNativePlatform() ? 'http://192.168.1.20:8787' : `http://${location.hostname}:8787`,
  ai: { baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'llama3' },
  ra: { username: '', apiKey: '' },
  fontSize: DEFAULT_FONT,
  pageMode: 'contents',
  theme: 'dark',
  seed: 'amber',
  readerTheme: 'app',
  readerBar: 'auto',
  reduceMotion: false,
};

const KEY = 'guide-shelf.settings';

export function useSettings() {
  const [s, setS] = useState<Settings>(() => {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; }
  });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }, [s]);
  return [s, setS] as const;
}

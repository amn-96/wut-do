import { useEffect, useState } from 'react';
import type { PageMode } from './PagedReader';

export interface Settings {
  serverUrl: string;
  ai: { baseUrl: string; apiKey: string; model: string };
  ra: { username: string; apiKey: string };
  fontSize: number;
  /** Multi-page guides: one page at a time from a contents list, or all pages as one scroll. */
  pageMode: PageMode;
}

/** Reader default text size; also the size at which a plain-text guide's 80 columns fill the width. */
export const DEFAULT_FONT = 17;

const DEFAULTS: Settings = {
  // Same host the UI was served from, so it works from other LAN devices.
  serverUrl: `http://${typeof location === 'undefined' ? '127.0.0.1' : location.hostname}:8787`,
  ai: { baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'llama3' },
  ra: { username: '', apiKey: '' },
  fontSize: DEFAULT_FONT,
  pageMode: 'contents',
};

const KEY = 'guide-shelf.settings';

export function useSettings() {
  const [s, setS] = useState<Settings>(() => {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; }
  });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }, [s]);
  return [s, setS] as const;
}

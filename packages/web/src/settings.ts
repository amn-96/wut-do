import { useEffect, useState } from 'react';

export interface Settings {
  serverUrl: string;
  ai: { baseUrl: string; apiKey: string; model: string };
  ra: { username: string; apiKey: string };
  fontSize: number;
}

const DEFAULTS: Settings = {
  serverUrl: 'http://127.0.0.1:8787',
  ai: { baseUrl: 'http://localhost:11434/v1', apiKey: '', model: 'llama3' },
  ra: { username: '', apiKey: '' },
  fontSize: 17,
};

const KEY = 'guide-shelf.settings';

export function useSettings() {
  const [s, setS] = useState<Settings>(() => {
    try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }; } catch { return DEFAULTS; }
  });
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private mode */ } }, [s]);
  return [s, setS] as const;
}

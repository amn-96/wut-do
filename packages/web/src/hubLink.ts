import { useCallback, useEffect, useState } from 'react';
import type { Settings } from './settings';

/** The app served by a hub at /app/ (installable as a PWA): it uses that hub, signed in with the hub's login cookie instead of a key. */
export const hosted = location.pathname.startsWith('/app');

export interface HubAddress { url: string; key: string }
export const hubAddress = (s: Pick<Settings, 'serverUrl' | 'serverApiKey'>): HubAddress | undefined =>
  hosted ? { url: '', key: '' } : s.serverUrl && s.serverApiKey ? { url: s.serverUrl, key: s.serverApiKey } : undefined;

/** Integrations the hub supplies. `rommUrl` is missing on hubs that cannot serve RomM to apps. */
export interface HubFeatures { ai?: boolean; rommUrl?: string; ra?: boolean }

export const hubFetch = ({ url, key }: HubAddress, path: string) =>
  fetch(`${url}/api/v1${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {} }).catch(() => { throw new Error("Can't reach the hub."); });

const KEY = 'wutdo.hubFeatures';
const NONE: HubFeatures = {};
const remembered = (url: string): HubFeatures | undefined => {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  return saved?.url === url ? saved.features : undefined;
};

/** What the hub supplies, remembered for when it is out of reach. `features` is null when the hub wants a login, undefined until known. */
export function useHubFeatures(address: HubAddress | undefined) {
  const url = address?.url, key = address?.key;
  const [features, setFeatures] = useState<HubFeatures | null | undefined>(() => (url === undefined ? NONE : remembered(url)));
  const reload = useCallback(async () => {
    if (url === undefined || key === undefined) return setFeatures(NONE);
    try {
      const res = await hubFetch({ url, key }, '/session');
      if (res.status === 401) { localStorage.removeItem(KEY); return setFeatures(null); }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const { ai, rommUrl, ra } = (await res.json()) as HubFeatures;
      localStorage.setItem(KEY, JSON.stringify({ url, features: { ai, rommUrl, ra } }));
      setFeatures({ ai, rommUrl, ra });
    } catch { setFeatures(remembered(url) ?? null); }
  }, [url, key]);
  useEffect(() => { void reload(); }, [reload]);
  return { features, reload };
}

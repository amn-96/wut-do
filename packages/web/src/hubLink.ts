import { useCallback, useEffect, useState } from 'react';
import type { Settings } from './settings';

/** The app served by a hub at /app/ (installable as a PWA): it uses that hub, signed in with the hub's login cookie instead of a key. */
export const hosted = location.pathname.startsWith('/app');

export interface HubAddress { url: string; key: string }
export const hubAddress = (s: Pick<Settings, 'serverUrl' | 'serverApiKey'>): HubAddress | undefined =>
  hosted ? { url: '', key: '' } : s.serverUrl && s.serverApiKey ? { url: s.serverUrl, key: s.serverApiKey } : undefined;

/** Integrations the hub supplies to the web app, which reaches them through the hub. */
export interface HubFeatures { ai?: boolean; romm?: boolean; ra?: boolean }
/** The hub's integration accounts, as a paired device keeps them. AI stays on the hub, so there is only word that it has one. */
export type HubCredentials = Partial<Pick<Settings, 'romm' | 'ra'>> & { ai?: true };

export const hubFetch = ({ url, key }: HubAddress, path: string) =>
  fetch(`${url}/api/v1${path}`, { headers: key ? { authorization: `Bearer ${key}` } : {}, redirect: 'error' }).catch(() => { throw new Error("Can't reach the hub."); });

/** What the hub answers on `path`, kept for when it is out of reach. `grant` is null when the hub refuses the login or key, undefined until known. */
export function useHubGrant<T>(address: HubAddress | undefined, path: '/session' | '/credentials') {
  const url = address?.url, key = address?.key;
  const storageKey = `wutdo.hub${path}`;
  const kept = (): T | undefined => {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    return saved && saved.url === url ? saved.grant : undefined;
  };
  const [grant, setGrant] = useState<T | null | undefined>(kept);
  const reload = useCallback(async () => {
    if (url === undefined || key === undefined) { localStorage.removeItem(storageKey); return setGrant(undefined); }
    try {
      const res = await hubFetch({ url, key }, path);
      if (res.status === 401) { localStorage.removeItem(storageKey); return setGrant(null); }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const answer = (await res.json()) as T;
      localStorage.setItem(storageKey, JSON.stringify({ url, grant: answer }));
      setGrant(answer);
    } catch { setGrant(kept() ?? null); }
  }, [url, key]);
  useEffect(() => { void reload(); }, [reload]);
  return { grant, reload };
}

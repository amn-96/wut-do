import type { Game, GuideRef } from '@wutdo/core';
import { useCallback, useEffect, useRef, useState } from 'react';

const KEY = 'hubAdminKey';
export const savedKey = () => localStorage.getItem(KEY) ?? '';
export const saveKey = (key: string) => localStorage.setItem(KEY, key);

export async function api<T = void>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: init.method,
    headers: { authorization: `Bearer ${savedKey()}`, ...(init.body ? { 'content-type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined,
  });
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `HTTP ${res.status}`);
  return res.status === 204 ? (undefined as T) : res.json();
}

/** GET `path` now and every `everyMs`; `reload` refetches at once. */
export function usePoll<T>(path: string, everyMs = 5000) {
  const [value, setValue] = useState<T>();
  const [error, setError] = useState('');
  const reload = useCallback(() => api<T>(path).then((fetched) => { setValue(fetched); setError(''); }, (e: Error) => setError(e.message)), [path]);
  const latest = useRef(reload);
  latest.current = reload;
  useEffect(() => { void latest.current(); const timer = setInterval(() => void latest.current(), everyMs); return () => clearInterval(timer); }, [everyMs, path]);
  return { value, error, reload };
}

export interface SearchHit { provider: GuideRef['provider']; name: string; games: Game[]; error?: string }
export interface PrecacheJob { id: number; ref: GuideRef; fillGaps: boolean; source: string; status: 'queued' | 'running' | 'done' | 'failed'; phase?: 'pages' | 'images'; done: number; total: number; pages: number; images: number; failed: string[]; error?: string }
export interface Metrics {
  since: string;
  requestsByClient: Record<string, number>;
  cache: { hit: number; stale: number; miss: number; bypass: number };
  cacheWrites: { count: number; bytes: number };
  upstream: Record<string, { fetches: number; bytes: number; byStatus: Record<string, number> }>;
}
export interface Device { id: string; name: string; pairedAt: number; lastSeenAt: number }
export interface Tunables { cachePageTtlHours: number; cacheImageTtlHours: number; browserImageConcurrency: number; browserIdleMs: number; ratePerMin: number; rateBurst: number }

/** A `RecordStore` kept on the hub (`/webstate/{store}`), so the web reader's games and notes live there and not in one browser. */
export class HubRecordStore<T extends { key: string }> {
  constructor(private store: 'games' | 'notes' | 'sync') {}
  all() { return api<T[]>(`/webstate/${this.store}`); }
  // Saved images (cover art) stay out: the hub keeps state, not media, and the reader never shows them.
  put(record: T) { return api(`/webstate/${this.store}`, { method: 'PUT', body: JSON.parse(JSON.stringify(record, (_, value) => (value?.bytes instanceof Uint8Array ? undefined : value))) }); }
  remove(key: string) { return api(`/webstate/${this.store}/${encodeURIComponent(key)}`, { method: 'DELETE' }); }
}

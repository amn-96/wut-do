import type { SyncInfo, SyncPackage, SyncPatch, SyncSource } from './content/sync';
import type { GuideRef } from './types';

/** Trades a pairing code from the hub admin for this device's own hub key. */
export async function pairWithHub(hubUrl: string, code: string, name: string): Promise<{ key: string; deviceId: string }> {
  let res: Response;
  try {
    res = await fetch(`${hubUrl}/api/v1/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.trim(), name: name.trim() }) });
  } catch {
    throw new Error("Can't reach the server.");
  }
  if (!res.ok) throw new Error({ 401: 'Code is wrong or expired.', 426: 'The hub requires https.', 429: 'Too many failed attempts from this network; wait 10 minutes.' }[res.status] ?? `Server answered ${res.status}.`);
  return res.json();
}

export interface HubArchiveInfo {
  key: string;
  ref: GuideRef;
  /** Compressed size. */
  bytes: number;
  uploadedAt: number;
  /** `PARSER_STAMPS` entry of the code that parsed it; an archive from other parser code is not used. */
  parser?: string;
}

/** What the app needs from the hub's guide archives; `HubArchives` is the real one. */
export interface HubArchiveSource {
  /** The hub's address. */
  readonly base: string;
  list(): Promise<HubArchiveInfo[]>;
  /** Undefined when the hub has no archive for the guide. */
  info(key: string): Promise<HubArchiveInfo | undefined>;
  download(info: HubArchiveInfo, onProgress: (done: number, total: number) => void): Promise<Uint8Array<ArrayBuffer>>;
  upload(ref: GuideRef, gz: Uint8Array<ArrayBuffer>, parser?: string): Promise<void>;
  /** Asks the hub to archive a guide this device just fetched through its proxy (the hub reparses it from its cache). */
  build(ref: GuideRef): Promise<void>;
}

/** A hub call that did not work, worded for the user: the text is the short reason ("timed out", "no connection", "key rejected"). */
export class HubError extends Error {}

/** `offline`: the user's Offline Mode. `down`: a call could not connect, so nothing is tried for a while. */
export type HubState = 'up' | 'offline' | 'down';
export const HUB_RETRY_MS = 5 * 60_000;
let offline = false, downUntil = 0, retry: ReturnType<typeof setTimeout> | undefined;
const watchers = new Set<() => void>();
// Deferred, as Offline Mode is set while the app renders.
const changed = () => queueMicrotask(() => watchers.forEach((watcher) => watcher()));

export const hubState = (): HubState => (offline ? 'offline' : Date.now() < downUntil ? 'down' : 'up');
export const onHubState = (watcher: () => void) => { watchers.add(watcher); return () => { watchers.delete(watcher); }; };
export function setHubOffline(on: boolean): void {
  if (offline === on) return;
  offline = on;
  changed();
}
export function reconnectHub(): void {
  if (!downUntil) return;
  downUntil = 0;
  clearTimeout(retry);
  changed();
}

/** Every call to the hub goes through here, so a device away from it waits out one failed call and not each one. */
export async function fetchHub(url: string, init?: RequestInit): Promise<Response> {
  const state = hubState();
  if (state !== 'up') throw new HubError(state === 'offline' ? 'offline mode' : 'no connection');
  try {
    return await fetch(url, init);
  } catch (e) {
    downUntil = Date.now() + HUB_RETRY_MS;
    clearTimeout(retry);
    retry = setTimeout(() => { downUntil = 0; changed(); }, HUB_RETRY_MS);
    changed();
    throw new HubError((e as Error).name === 'TimeoutError' ? 'timed out' : 'no connection');
  }
}

const CHUNK_BYTES = 1024 * 1024;

class HubApi {
  constructor(readonly base: string, private apiKey: string) {}

  /** A `404`, and any status in `expected`, is returned for the caller to read; other failures throw `HubError`. */
  protected async call(path: string, timeoutMs: number, init: RequestInit = {}, expected: number[] = []): Promise<Response> {
    const res = await fetchHub(`${this.base}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${this.apiKey}`, ...init.headers }, signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 401 || res.status === 403) throw new HubError('key rejected');
    if (res.status === 426) throw new HubError('https required');
    if (res.status === 429) throw new HubError('rate limited, try again shortly');
    if (res.status >= 400 && res.status !== 404 && !expected.includes(res.status)) throw new HubError(`server answered ${res.status}`);
    return res;
  }
}

export class HubArchives extends HubApi implements HubArchiveSource {
  async list(): Promise<HubArchiveInfo[]> { return (await this.call('/archives', 8_000)).json(); }

  async info(key: string): Promise<HubArchiveInfo | undefined> {
    const res = await this.call(`/archives/info?key=${encodeURIComponent(key)}`, 5_000);
    return res.status === 404 ? undefined : res.json();
  }

  async download(info: HubArchiveInfo, onProgress: (done: number, total: number) => void): Promise<Uint8Array<ArrayBuffer>> {
    const out = new Uint8Array(info.bytes);
    for (let start = 0; start < info.bytes; start += CHUNK_BYTES) {
      const end = Math.min(start + CHUNK_BYTES, info.bytes);
      const res = await this.call(`/archives/chunk?key=${encodeURIComponent(info.key)}&start=${start}&end=${end}`, 30_000);
      if (res.status === 404) throw new HubError('archive was removed');
      out.set(new Uint8Array(await res.arrayBuffer()), start);
      onProgress(end, info.bytes);
    }
    return out;
  }

  async upload(ref: GuideRef, gz: Uint8Array<ArrayBuffer>, parser?: string): Promise<void> {
    await this.call('/archives', 300_000, { method: 'PUT', body: gz, headers: { 'x-archive-ref': encodeURIComponent(JSON.stringify(ref)), ...(parser && { 'x-archive-parser': parser }) } });
  }

  async build(ref: GuideRef): Promise<void> {
    await this.call('/archives/build', 5_000, { method: 'POST', body: JSON.stringify({ ref }), headers: { 'content-type': 'application/json' } });
  }
}

const SYNC_TIMEOUT_MS = 5_000;

/** The hub's reading-state packages. A hub from before sync answers `404` to all of it, which is a `HubError` here. */
export class HubSync extends HubApi implements SyncSource {
  async list(): Promise<SyncInfo[]> {
    const res = await this.call('/sync', SYNC_TIMEOUT_MS);
    if (res.status === 404) throw new HubError('no sync on this hub version');
    return res.json();
  }

  async get(key: string): Promise<SyncPackage | undefined> {
    const res = await this.call(`/sync/package?key=${encodeURIComponent(key)}`, SYNC_TIMEOUT_MS);
    return res.status === 404 ? undefined : res.json();
  }

  async patch(patch: SyncPatch): Promise<{ saved: SyncInfo } | { current: SyncPackage | undefined }> {
    const res = await this.call('/sync/package', SYNC_TIMEOUT_MS, { method: 'PATCH', body: JSON.stringify(patch), headers: { 'content-type': 'application/json' } }, [409]);
    if (res.status === 404) throw new HubError('no sync on this hub version');
    const answer = await res.json();
    return res.status === 409 ? { current: answer.current ?? undefined } : { saved: answer };
  }
}

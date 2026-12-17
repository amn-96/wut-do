import type { GuideRef } from './types';

/** Trades a pairing code from the hub admin for this device's own hub key. */
export async function pairWithHub(hubUrl: string, code: string, name: string): Promise<{ key: string; deviceId: string }> {
  let res: Response;
  try {
    res = await fetch(`${hubUrl}/api/v1/pair`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: code.trim(), name: name.trim() }) });
  } catch {
    throw new Error("Can't reach the server.");
  }
  if (!res.ok) throw new Error({ 401: 'Code is wrong or expired.', 429: 'Too many failed attempts from this network; wait 10 minutes.' }[res.status] ?? `Server answered ${res.status}.`);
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

const CHUNK_BYTES = 1024 * 1024;

export class HubArchives implements HubArchiveSource {
  constructor(private base: string, private apiKey: string) {}

  private async call(path: string, timeoutMs: number, init: RequestInit = {}): Promise<Response> {
    let res: Response;
    try {
      res = await fetch(`${this.base}/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${this.apiKey}`, ...init.headers }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      throw new HubError((e as Error).name === 'TimeoutError' ? 'timed out' : 'no connection');
    }
    if (res.status === 401 || res.status === 403) throw new HubError('key rejected');
    if (res.status === 429) throw new HubError('rate limited, try again shortly');
    if (res.status >= 400 && res.status !== 404) throw new HubError(`server answered ${res.status}`);
    return res;
  }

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

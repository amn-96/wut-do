import { fetchHub, hubState } from './hub';
import type { ByteHttpClient, BytesResponse, HttpClient, HttpResponse } from './types';

export const DEFAULT_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

/** Sent with every request to the site. Steam hides a mature game's guides behind a warning without this one. */
export const SITE_COOKIES: Record<string, string> = { 'steamcommunity.com': 'wants_mature_content=1' };

/**
 * Sent instead of a browser User-Agent. Bulbapedia (Cloudflare) challenges a browser one coming from anything but a browser, and
 * answers a client that says what it is.
 */
export const SITE_AGENTS: Record<string, string> = { 'bulbapedia.bulbagarden.net': 'WutDo (game guide reader)', 'archives.bulbagarden.net': 'WutDo (game guide reader)' };
// The hub web app fetches its own relative addresses, which `new URL` rejects.
const agentFor = (url: string) => (URL.canParse(url) && SITE_AGENTS[new URL(url).hostname]) || DEFAULT_UA;

export class FetchHttpClient implements HttpClient {
  async get(url: string, opts?: { headers?: Record<string, string> }): Promise<HttpResponse> {
    const res = await fetch(url, { headers: { 'user-agent': agentFor(url), ...opts?.headers }, redirect: 'follow' });
    return { status: res.status, text: await res.text(), url: res.url };
  }
  async getBytes(url: string): Promise<BytesResponse> {
    const res = await fetch(url, { headers: { 'user-agent': agentFor(url) }, redirect: 'follow' });
    return { status: res.status, type: res.headers.get('content-type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) };
  }
}

/** Routes through a WutDo server (the dev server or a paired hub) to dodge CORS and Cloudflare; `apiKey` is the hub's Bearer key. */
export class ProxyHttpClient implements HttpClient {
  fresh = false;
  constructor(private proxyBase: string, private apiKey = '') {}
  private get auth(): Record<string, string> { return this.apiKey ? { authorization: `Bearer ${this.apiKey}` } : {}; }
  private call(query: string, headers: Record<string, string>): Promise<Response> {
    // A request a suspended app never gets an answer to would otherwise hold up the whole download queue.
    return fetchHub(`${this.proxyBase}/api/v1/proxy?${this.fresh ? 'fresh=1&' : ''}${query}`, { headers, signal: AbortSignal.timeout(120_000) }).catch((e: Error) => { throw new Error(`Can't reach the hub (${e.message}).`); });
  }
  /** Finds out whether the hub is there at all, which shuts it off for a while when not. */
  async ping(): Promise<void> {
    await fetchHub(`${this.proxyBase}/api/v1/health`, { headers: this.auth, signal: AbortSignal.timeout(5_000) });
  }
  async get(url: string, opts?: { headers?: Record<string, string> }): Promise<HttpResponse> {
    const res = await this.call(`url=${encodeURIComponent(url)}`, { ...opts?.headers, ...this.auth });
    return { status: res.status, text: await res.text(), url: res.headers.get('x-final-url') ?? url };
  }
  /** `bytes=1` makes the server return the raw body even for browser-fetched (Cloudflare) hosts. */
  async getBytes(url: string): Promise<BytesResponse> {
    const res = await this.call(`bytes=1&url=${encodeURIComponent(url)}`, this.auth);
    return { status: res.status, type: res.headers.get('content-type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) };
  }
}

/** Tries `primary`; on a throw or a blocked/failed answer (403, 5xx) retries on `fallback` if there is one. `log` gets one line per request. */
export class FallbackHttpClient implements HttpClient {
  constructor(
    private primary: ByteHttpClient,
    private fallback?: ByteHttpClient,
    private log: (line: string) => void = () => {},
  ) {}
  get fresh() { return this.fallback?.fresh ?? false; }
  set fresh(on: boolean) { if (this.fallback) this.fallback.fresh = on; }
  get(url: string, opts?: { headers?: Record<string, string> }) { return this.run(url, (client) => client.get(url, opts)); }
  getBytes(url: string) { return this.run(url, (client) => client.getBytes(url)); }

  private async run<T extends { status: number }>(url: string, call: (client: ByteHttpClient) => Promise<T>): Promise<T> {
    const host = new URL(url).hostname;
    const began = Date.now();
    let failure: string;
    try {
      const response = await call(this.primary);
      if (response.status !== 403 && response.status < 500) { this.log(`device ${host} ${response.status} ${Date.now() - began}ms`); return response; }
      failure = `status ${response.status}`;
    } catch (e) { failure = (e as Error).message; }
    if (!this.fallback) throw new Error(`device fetch failed (${failure}) and no server is set: ${url}`);
    const response = await call(this.fallback);
    this.log(`server ${host} ${response.status} ${Date.now() - began}ms (device: ${failure})`);
    return response;
  }
}

/**
 * Through the hub unless it is offline or down (`fetchHub`), else on the device. An answer from the hub is kept, even a failed one,
 * except a 403: the hub's headless browser was challenged, and the device's WebView can ask the user to clear it. A hub that has not
 * answered in `timeoutMs` counts the same way if it still answers a ping: a challenged one takes about 30 s to say so. Such a site goes
 * to the device for `blockedMs`.
 */
export class HubFirstHttpClient implements HttpClient {
  private blockedUntil = new Map<string, number>();
  constructor(
    private hub: ByteHttpClient & { ping?(): Promise<void> },
    private device: ByteHttpClient,
    private log: (line: string) => void = () => {},
    private now = Date.now,
    private blockedMs = 10 * 60_000,
    private timeoutMs = 10_000,
  ) {}
  get fresh() { return this.hub.fresh ?? false; }
  set fresh(on: boolean) { this.hub.fresh = on; }
  get(url: string, opts?: { headers?: Record<string, string> }) { return this.run(url, (client) => client.get(url, opts)); }
  getBytes(url: string) { return this.run(url, (client) => client.getBytes(url)); }

  private async run<T extends { status: number }>(url: string, call: (client: ByteHttpClient) => Promise<T>): Promise<T> {
    const host = new URL(url).hostname;
    if (hubState() === 'up' && this.now() >= (this.blockedUntil.get(host) ?? 0)) {
      try {
        const slow = new Promise<undefined>((resolve) => AbortSignal.timeout(this.timeoutMs).addEventListener('abort', () => resolve(undefined)));
        const answer = await Promise.race([call(this.hub), slow]);
        if (answer && answer.status !== 403) return answer;
        if (!answer) await this.hub.ping?.();
        this.blockedUntil.set(host, this.now() + this.blockedMs);
        this.log(`hub ${answer ? 'blocked (403)' : `silent for ${this.timeoutMs / 1000}s`} on ${host}, on device for ${this.blockedMs / 60_000} min`);
      } catch (e) {
        this.log(`hub unreachable (${(e as Error).message}), on device`);
      }
    }
    const began = this.now();
    const response = await call(this.device);
    this.log(`device ${host} ${response.status} ${this.now() - began}ms`);
    return response;
  }
}

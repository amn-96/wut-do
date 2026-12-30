import { join } from 'node:path';
import type { ByteHttpClient } from '@wutdo/core';
import { BROWSER_GONE } from './browser.js';
import { cacheKey, createCache, type CachedResponse } from './cache.js';
import type { Config } from './config.js';
import { HttpError, assertAllowed, safeGet } from './guard.js';

export interface Fetchers { browser: ByteHttpClient; plain: typeof safeGet }
export type CacheOutcome = 'hit' | 'stale' | 'miss' | 'bypass' | 'refresh';
export type Emit = (event: string, fields: Record<string, unknown>) => void;

const withTimeout = <T>(work: Promise<T>, ms: number) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new HttpError(504, 'timed out')), ms).unref())]);

const hours = (count: number) => count * 3_600_000;

/** The one path to the sites: allowlist, disk cache, coalescing of identical in-flight fetches, then plain fetch or Chromium. Used by /proxy and by the hub's own providers. */
export function createUpstream(config: Config, fetchers: Fetchers, emit: Emit) {
  const cache = createCache(join(config.dataDir, 'cache'));
  const inFlight = new Map<string, Promise<{ response: CachedResponse; stored: boolean }>>();

  async function viaBrowser<T>(url: URL, work: () => Promise<T>): Promise<T> {
    try {
      return await withTimeout(work(), config.browserTimeoutMs);
    } catch (e) {
      // The browser layer has already dropped the dead Chromium, so this try launches a new one.
      if (!BROWSER_GONE.test((e as Error).message)) throw e;
      emit('browser.retry', { host: url.hostname, message: (e as Error).message });
      return withTimeout(work(), config.browserTimeoutMs);
    }
  }

  async function fetchUpstream(url: URL, bytes: boolean): Promise<CachedResponse> {
    const began = Date.now();
    const via = config.browserHosts.includes(url.hostname) ? 'chromium' : 'plain';
    let response: CachedResponse;
    if (via === 'plain') {
      const upstream = await fetchers.plain(url, config);
      response = { status: upstream.status, type: upstream.type, finalUrl: upstream.url, body: upstream.body };
    } else if (bytes) {
      const image = await viaBrowser(url, () => fetchers.browser.getBytes(url.toString()));
      response = { status: image.status, type: image.type || 'application/octet-stream', body: Buffer.from(image.bytes) };
    } else {
      const page = await viaBrowser(url, () => fetchers.browser.get(url.toString()));
      response = { status: page.status, type: 'text/html; charset=utf-8', finalUrl: page.url, body: Buffer.from(page.text) };
    }
    emit('fetch.upstream', { host: url.hostname, via, status: response.status, ms: Date.now() - began, bytes: response.body.length });
    return response;
  }

  /**
   * `fresh` skips the cached copy (a device re-downloading a guide) and stores the new answer. `anyAge` keeps a cached copy past its TTL
   * and fetches only what is not cached at all.
   */
  async function get(url: URL, bytes: boolean, fresh = false, anyAge = false): Promise<{ response: CachedResponse; outcome: CacheOutcome }> {
    assertAllowed(url, config.proxyAllowHosts);
    const key = cacheKey(url.toString(), bytes);
    const kind = bytes ? 'image' : 'page';
    const ttlMs = hours(bytes ? config.cacheImageTtlHours : config.cachePageTtlHours);

    const cached = await cache.read(key);
    let response = cached?.response;
    let outcome: CacheOutcome = 'hit';
    if (fresh || !cached || (!anyAge && Date.now() - cached.storedAt >= ttlMs)) {
      let fetching = inFlight.get(key);
      if (!fetching) {
        fetching = fetchUpstream(url, bytes).then(async (fetched) => {
          if (fetched.body.length > config.maxResponseBytes) throw new HttpError(502, 'response too large');
          const stored = fetched.status >= 200 && fetched.status < 300 && !(bytes && fetched.type.startsWith('text/html'));
          if (stored) {
            await cache.write(key, fetched);
            emit('cache.write', { host: url.hostname, bytes: fetched.body.length, kind });
          }
          return { response: fetched, stored };
        }).finally(() => inFlight.delete(key));
        inFlight.set(key, fetching);
      }
      const fetched = await fetching;
      response = fetched.response;
      outcome = !fetched.stored ? 'bypass' : fresh ? 'refresh' : cached ? 'stale' : 'miss';
    }
    emit('cache.read', { host: url.hostname, kind, outcome });
    return { response: response!, outcome };
  }

  const client = (read: (url: URL, bytes: boolean) => Promise<CachedResponse>): ByteHttpClient => ({
    async get(url) {
      const response = await read(new URL(url), false);
      return { status: response.status, text: response.body.toString('utf8'), url: response.finalUrl ?? url };
    },
    async getBytes(url) {
      const response = await read(new URL(url), true);
      return { status: response.status, type: response.type, bytes: response.body };
    },
  });

  const http = client(async (url, bytes) => (await get(url, bytes)).response);
  const gapHttp = client(async (url, bytes) => (await get(url, bytes, false, true)).response);
  /** Cached copies only, however old; no site is contacted. `onMiss` hears each address asked for that is not cached. */
  const cacheOnly = (onMiss: (url: string, bytes: boolean) => void) => client(async (url, bytes) => {
    const cached = await cache.read(cacheKey(url.toString(), bytes));
    if (cached) return cached.response;
    onMiss(url.toString(), bytes);
    throw new Error(`Not cached: ${url}`);
  });
  return { get, http, gapHttp, cacheOnly, cache };
}

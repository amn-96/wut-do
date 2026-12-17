import { join } from 'node:path';
import type { ByteHttpClient } from '@wutdo/core';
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

  async function fetchUpstream(url: URL, bytes: boolean): Promise<CachedResponse> {
    const began = Date.now();
    const via = config.browserHosts.includes(url.hostname) ? 'chromium' : 'plain';
    let response: CachedResponse;
    if (via === 'plain') {
      const upstream = await fetchers.plain(url, config);
      response = { status: upstream.status, type: upstream.type, finalUrl: upstream.url, body: upstream.body };
    } else if (bytes) {
      const image = await withTimeout(fetchers.browser.getBytes(url.toString()), config.browserTimeoutMs);
      response = { status: image.status, type: image.type || 'application/octet-stream', body: Buffer.from(image.bytes) };
    } else {
      const page = await withTimeout(fetchers.browser.get(url.toString()), config.browserTimeoutMs);
      response = { status: page.status, type: 'text/html; charset=utf-8', finalUrl: page.url, body: Buffer.from(page.text) };
    }
    emit('fetch.upstream', { host: url.hostname, via, status: response.status, ms: Date.now() - began, bytes: response.body.length });
    return response;
  }

  /** `fresh` skips the cached copy (a device re-downloading a guide) and stores the new answer. */
  async function get(url: URL, bytes: boolean, fresh = false): Promise<{ response: CachedResponse; outcome: CacheOutcome }> {
    assertAllowed(url, config.proxyAllowHosts);
    const key = cacheKey(url.toString(), bytes);
    const kind = bytes ? 'image' : 'page';
    const ttlMs = hours(bytes ? config.cacheImageTtlHours : config.cachePageTtlHours);

    const cached = await cache.read(key);
    let response = cached?.response;
    let outcome: CacheOutcome = 'hit';
    if (fresh || !cached || Date.now() - cached.storedAt >= ttlMs) {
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

  /** Any cached copy, however old; never contacts the site. */
  async function cachedOnly(url: URL, bytes: boolean): Promise<CachedResponse> {
    const cached = await cache.read(cacheKey(url.toString(), bytes));
    if (!cached) throw new HttpError(504, `not cached: ${url}`);
    return cached.response;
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
  return { get, http, cachedHttp: client(cachedOnly), cache };
}

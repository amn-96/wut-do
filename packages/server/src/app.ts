import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { guards } from './auth.js';
import { cacheKey, createCache, type CachedResponse } from './cache.js';
import type { Browser } from './browser.js';
import type { Config } from './config.js';
import { HttpError, assertAllowed, safeGet } from './guard.js';

const run = promisify(execFile);

export interface Fetchers { browser: Pick<Browser, 'get' | 'getBytes'>; plain: typeof safeGet }

const withTimeout = <T>(work: Promise<T>, ms: number) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new HttpError(504, 'timed out')), ms).unref())]);

export function createApp(config: Config, fetchers: Fetchers, log: (line: string) => void = (line) => console.log(line)) {
  const emit = (event: string, fields: Record<string, unknown>) => log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
  const api = new Hono<{ Variables: { ip: string; key: string; cache?: string } }>();
  api.use('*', cors({ origin: (origin) => (config.corsOrigins.includes(origin) ? origin : null), allowHeaders: ['Authorization', 'Content-Type'], exposeHeaders: ['x-final-url'] }));
  api.use('*', guards(config));
  api.use('*', bodyLimit({ maxSize: config.maxBodyBytes, onError: (c) => c.json({ error: 'body too large' }, 413) }));

  api.get('/health', async (c) => {
    let ytdlp: string | null = null;
    try { ytdlp = (await run(config.ytDlpBin, ['--version'])).stdout.trim(); } catch { /* not installed */ }
    return c.json({ ok: true, ytdlp, ai: config.aiBaseUrls.length > 0 });
  });

  const cache = createCache(join(config.dataDir, 'cache'));
  const inFlight = new Map<string, Promise<CachedResponse>>();
  const hours = (count: number) => count * 3_600_000;

  async function fetchUpstream(url: URL, bytes: boolean): Promise<CachedResponse> {
    const began = Date.now();
    const via = config.browserHosts.includes(url.hostname) ? 'chromium' : 'plain';
    let response: CachedResponse;
    if (via === 'plain') {
      const upstream = await fetchers.plain(url, config);
      response = { status: upstream.status, type: upstream.type, finalUrl: upstream.url, body: upstream.body };
    } else if (bytes) {
      const image = await withTimeout(fetchers.browser.getBytes(url.toString()), config.browserTimeoutMs);
      response = { status: image.status, type: image.type || 'application/octet-stream', body: image.bytes };
    } else {
      const page = await withTimeout(fetchers.browser.get(url.toString()), config.browserTimeoutMs);
      response = { status: page.status, type: 'text/html; charset=utf-8', finalUrl: page.url, body: Buffer.from(page.text) };
    }
    emit('fetch.upstream', { host: url.hostname, via, status: response.status, ms: Date.now() - began, bytes: response.body.length });
    return response;
  }

  /**
   * GET /proxy?url=[&bytes=1]  Allowlisted GET. Cloudflare hosts go through headless Chromium (see browser.ts); others use a
   * public-address-only fetch. `bytes=1` asks for the raw body (images); for Chromium hosts that is the network response, not the rendered DOM.
   * Successful answers are cached on disk, shared by all keys and devices.
   */
  api.get('/proxy', async (c) => {
    const raw = c.req.query('url');
    if (!raw) return c.json({ error: 'url required' }, 400);
    let url: URL;
    try { url = new URL(raw); } catch { return c.json({ error: 'bad url' }, 400); }
    assertAllowed(url, config.proxyAllowHosts);
    const bytes = c.req.query('bytes') === '1';
    const key = cacheKey(url.toString(), bytes);
    const ttlMs = hours(bytes ? config.cacheImageTtlHours : config.cachePageTtlHours);

    const cached = await cache.read(key);
    let response = cached?.response;
    if (cached && Date.now() - cached.storedAt < ttlMs) {
      c.set('cache', 'hit');
    } else {
      c.set('cache', cached ? 'stale' : 'miss');
      let fetching = inFlight.get(key);
      if (!fetching) {
        fetching = fetchUpstream(url, bytes).then(async (fetched) => {
          if (fetched.body.length > config.maxResponseBytes) throw new HttpError(502, 'response too large');
          const real = fetched.status >= 200 && fetched.status < 300 && !(bytes && fetched.type.startsWith('text/html'));
          if (real) {
            await cache.write(key, fetched);
            emit('cache.write', { host: url.hostname, bytes: fetched.body.length, kind: bytes ? 'image' : 'page' });
          } else c.set('cache', 'bypass');
          return fetched;
        }).finally(() => inFlight.delete(key));
        inFlight.set(key, fetching);
      }
      response = await fetching;
    }
    return new Response(new Uint8Array(response!.body), { status: response!.status, headers: { 'content-type': response!.type, ...(response!.finalUrl ? { 'x-final-url': response!.finalUrl } : {}) } });
  });

  api.get('/cache', async (c) => c.json(await cache.stats()));
  api.delete('/cache', async (c) => { await cache.purge(); return c.json(await cache.stats()); });

  /** POST /media/resolve {url}  Metadata + direct stream URLs via yt-dlp, limited to MEDIA_ALLOW_HOSTS. yt-dlp is Python, so it cannot run on-device. */
  api.post('/media/resolve', async (c) => {
    const { url } = await c.req.json<{ url?: string }>();
    let target: URL;
    try { target = new URL(url ?? ''); } catch { return c.json({ error: 'url required' }, 400); }
    assertAllowed(target, config.mediaAllowHosts);
    try {
      const { stdout } = await run(config.ytDlpBin, ['-J', '--no-playlist', '--ignore-config', '--', target.toString()], { maxBuffer: 32 * 1024 * 1024, timeout: 60_000 });
      const video = JSON.parse(stdout);
      return c.json({
        id: video.id, title: video.title, uploader: video.uploader, duration: video.duration, thumbnail: video.thumbnail, webpageUrl: video.webpage_url,
        formats: (video.formats ?? []).filter((f: any) => f.url && f.vcodec !== 'none' && f.acodec !== 'none')
          .map((f: any) => ({ id: f.format_id, ext: f.ext, height: f.height, url: f.url })),
      });
    } catch (e: any) {
      return c.json({ error: e.code === 'ENOENT' ? 'yt-dlp not installed' : String(e.stderr ?? e.message).slice(0, 300) }, e.code === 'ENOENT' ? 501 : 502);
    }
  });

  /**
   * POST /ai/chat  Optional passthrough so a browser can reach a self-hosted OpenAI-compatible endpoint without CORS setup.
   * Body: {baseUrl, apiKey?, ...openai chat body}. baseUrl must exactly match AI_ALLOW_BASE_URLS. The key is forwarded, never stored or logged.
   * Streams SSE through untouched.
   */
  api.post('/ai/chat', async (c) => {
    const { baseUrl, apiKey, ...chatBody } = await c.req.json<{ baseUrl?: string; apiKey?: string } & Record<string, unknown>>();
    const base = baseUrl?.replace(/\/+$/, '') ?? '';
    if (!config.aiBaseUrls.includes(base)) return c.json({ error: 'baseUrl not allowed' }, 403);
    const upstream = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(config.aiTimeoutMs),
      headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify(chatBody),
    });
    return new Response(upstream.body, { status: upstream.status, headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' } });
  });

  const app = new Hono<{ Variables: { ip: string; key: string; cache?: string } }>();
  // Liveness only: no auth, no body, nothing about the deployment. For the container healthcheck and uptime monitors.
  app.get('/healthz', (c) => c.text('ok'));
  app.use('*', async (c, next) => {
    const began = Date.now();
    await next();
    const target = c.req.query('url');
    emit('request', { ip: c.get('ip'), key: c.get('key'), method: c.req.method, path: c.req.path, host: target && URL.canParse(target) ? new URL(target).hostname : undefined, cache: c.get('cache'), status: c.res.status, ms: Date.now() - began });
  });
  app.route('/api/v1', api);
  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status as 403);
    emit('error', { error: e.name, message: e.message.slice(0, 200) });
    return c.json({ error: 'upstream failure' }, 502);
  });
  return app;
}

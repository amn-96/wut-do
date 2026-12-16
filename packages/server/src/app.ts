import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { type AuthVariables, guards } from './auth.js';
import { cacheKey, createCache, type CachedResponse } from './cache.js';
import type { Browser } from './browser.js';
import type { Config } from './config.js';
import { createDevices } from './devices.js';
import { createSettings } from './settings.js';
import { HttpError, assertAllowed, safeGet } from './guard.js';

const run = promisify(execFile);

export interface Fetchers { browser: Pick<Browser, 'get' | 'getBytes'>; plain: typeof safeGet }

const withTimeout = <T>(work: Promise<T>, ms: number) =>
  Promise.race([work, new Promise<never>((_, reject) => setTimeout(() => reject(new HttpError(504, 'timed out')), ms).unref())]);

export function createApp(config: Config, fetchers: Fetchers, log: (line: string) => void = (line) => console.log(line)) {
  const emit = (event: string, fields: Record<string, unknown>) => log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
  type Variables = AuthVariables & { cache?: string };
  const settings = createSettings(config);
  const devices = createDevices(config.dataDir);
  const { ipGate, authenticate, admin, retune, failed } = guards(config, devices);
  const seen = new Set<string>();
  const api = new Hono<{ Variables: Variables }>();
  api.use('*', cors({ origin: (origin) => (config.corsOrigins.includes(origin) ? origin : null), allowHeaders: ['Authorization', 'Content-Type'], exposeHeaders: ['x-final-url'] }));
  api.use('*', ipGate);
  api.use('*', bodyLimit({ maxSize: config.maxBodyBytes, onError: (c) => c.json({ error: 'body too large' }, 413) }));

  /** POST /pair {code, name}  Trades a pairing code for a device key. No bearer; a wrong or expired code counts as a failed auth for the caller's IP. */
  api.post('/pair', async (c) => {
    const { code, name } = await c.req.json<{ code?: string; name?: string }>();
    const deviceName = typeof name === 'string' ? name.trim() : '';
    if (!deviceName || deviceName.length > 64) return c.json({ error: 'name required (1-64 characters)' }, 400);
    const paired = typeof code === 'string' ? await devices.pair(code, deviceName) : undefined;
    if (!paired) { failed(c); return c.json({ error: 'invalid or expired code' }, 401); }
    emit('device.pair', { deviceId: paired.device.id, name: deviceName });
    return c.json({ key: paired.key, deviceId: paired.device.id });
  });

  api.use('*', authenticate);
  api.use('*', async (c, next) => {
    const device = c.get('device');
    if (device) {
      await devices.touch(device);
      if (!seen.has(device.id)) { seen.add(device.id); emit('device.seen', { deviceId: device.id, name: device.name }); }
    }
    return next();
  });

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

  api.get('/cache', admin, async (c) => c.json(await cache.stats()));
  api.delete('/cache', admin, async (c) => { await cache.purge(); return c.json(await cache.stats()); });

  api.post('/pair/code', admin, (c) => c.json(devices.issueCode()));
  api.get('/devices', admin, (c) => c.json(devices.list()));
  api.delete('/devices/:id', admin, async (c) => {
    const revoked = await devices.revoke(c.req.param('id'));
    if (!revoked) return c.json({ error: 'no such device' }, 404);
    emit('device.revoke', { deviceId: revoked.id, name: revoked.name });
    return c.body(null, 204);
  });

  api.get('/settings', admin, (c) => c.json(settings.current()));
  api.put('/settings', admin, async (c) => {
    const patch = await c.req.json();
    const invalid = await settings.update(patch);
    if (invalid) return c.json({ error: invalid }, 400);
    retune();
    emit('settings.change', { fields: patch });
    return c.json(settings.current());
  });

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

  const app = new Hono<{ Variables: Variables }>();
  // Liveness only: no auth, no body, nothing about the deployment. For the container healthcheck and uptime monitors.
  app.get('/healthz', (c) => c.text('ok'));
  app.use('*', async (c, next) => {
    const began = Date.now();
    await next();
    const target = c.req.query('url');
    emit('request', { ip: c.get('ip'), key: c.get('key'), device: c.get('device')?.name, method: c.req.method, path: c.req.path, host: target && URL.canParse(target) ? new URL(target).hostname : undefined, cache: c.get('cache'), status: c.res.status, ms: Date.now() - began });
  });
  app.route('/api/v1', api);
  app.onError((e, c) => {
    if (e instanceof HttpError) return c.json({ error: e.message }, e.status as 403);
    emit('error', { error: e.name, message: e.message.slice(0, 200) });
    return c.json({ error: 'upstream failure' }, 502);
  });
  return app;
}

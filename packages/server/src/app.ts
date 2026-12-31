import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { serveStatic } from '@hono/node-server/serve-static';
import { join } from 'node:path';
import { type GuideRef, PARSER_STAMPS, RommClient, type RommRom, type RommTransport, type SyncPatch, createProviders, imageUrls } from '@wutdo/core';
import { type Context, Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { compress } from 'hono/compress';
import { cors } from 'hono/cors';
import { createArchives } from './archives.js';
import { cachedGuides } from './catalogue.js';
import { type AuthVariables, arrivedSecurely, guards } from './auth.js';
import type { Config } from './config.js';
import { createDevices } from './devices.js';
import { HttpError, assertAllowed } from './guard.js';
import { createMetrics } from './metrics.js';
import { createPrecache } from './precache.js';
import { createSettings } from './settings.js';
import { createSync } from './sync.js';
import { type Fetchers, createUpstream } from './upstream.js';

const run = promisify(execFile);
const HUB = 'Hub';

const rommTransport: RommTransport = async ({ method, url, headers, body }) => {
  const res = await fetch(url, { method, headers: body ? { ...headers, 'content-type': 'application/json' } : headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10_000) });
  const text = await res.text();
  try { return { status: res.status, json: text ? JSON.parse(text) : undefined }; } catch { return { status: res.status, json: undefined }; }
};

const jsonBody = <T>(c: Context) => c.req.json<T>().catch(() => { throw new HttpError(400, 'invalid JSON body'); });

export function createApp(config: Config, fetchers: Fetchers, log: (line: string) => void = (line) => console.log(line)) {
  const metrics = createMetrics();
  const emit = (event: string, fields: Record<string, unknown>) => {
    metrics.record(event, fields);
    log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
  };
  type Variables = AuthVariables & { cache?: string };
  const settings = createSettings(config);
  const devices = createDevices(config.dataDir);
  const { ipGate, authenticate, admin, login, logout, retune, failed } = guards(config, devices);
  const seen = new Set<string>();
  const api = new Hono<{ Variables: Variables }>();
  api.use('*', cors({ origin: (origin) => (config.corsOrigins.includes(origin) ? origin : null), allowHeaders: ['Authorization', 'Content-Type', 'x-archive-ref', 'x-archive-parser'], exposeHeaders: ['x-final-url'] }));
  // Keys, passwords and the credentials handed to devices must not cross a network unencrypted.
  api.use('*', async (c, next) => (arrivedSecurely(c, config.trustedProxyHops) ? next() : c.json({ error: 'https required' }, 426)));
  api.use('*', ipGate);
  const limit = (maxSize: number) => bodyLimit({ maxSize, onError: (c) => c.json({ error: 'body too large' }, 413) });
  const smallBody = limit(config.maxBodyBytes);
  const archiveBody = limit(config.maxArchiveBytes);
  api.use('*', (c, next) => (c.req.path === '/api/v1/archives' && c.req.method === 'PUT' ? archiveBody(c, next) : smallBody(c, next)));

  /** POST /pair {code, name}  Trades a pairing code for a device key. No bearer; a wrong or expired code counts as a failed auth for the caller's IP. */
  api.post('/pair', async (c) => {
    const { code, name } = await jsonBody<{ code?: string; name?: string }>(c);
    const deviceName = typeof name === 'string' ? name.trim() : '';
    if (!deviceName || deviceName.length > 64) return c.json({ error: 'name required (1-64 characters)' }, 400);
    const paired = typeof code === 'string' ? await devices.pair(code, deviceName) : undefined;
    if (!paired) { failed(c); return c.json({ error: 'invalid or expired code' }, 401); }
    emit('device.pair', { deviceId: paired.device.id, name: deviceName });
    return c.json({ key: paired.key, deviceId: paired.device.id });
  });

  /** POST /login {user, password}  Dashboard session cookie (HUB_USER / HUB_PASSWORD). A wrong pair counts as a failed auth. */
  api.post('/login', async (c) => {
    if (!config.hubPassword) return c.json({ error: 'login is not configured' }, 501);
    const { user, password } = await jsonBody<{ user?: string; password?: string }>(c);
    if (await login(c, String(user ?? ''), String(password ?? ''))) return c.body(null, 204);
    failed(c);
    return c.json({ error: 'wrong user or password' }, 401);
  });
  api.post('/logout', (c) => { logout(c); return c.body(null, 204); });

  api.use('*', authenticate);
  // A login is the web app's credential, so it may do what a paired device does.
  const VIEWER_PATHS = ['/session', '/health', '/proxy', '/archives', '/archives/info', '/archives/chunk', '/archives/build', '/jobs', '/ai/hub/chat/completions', '/ai/hub/embeddings', '/sync', '/sync/package'].map((path) => `/api/v1${path}`);
  const VIEWER_PREFIXES = ['/api/v1/romm/', '/api/v1/ra/', '/api/v1/sgdb/'];
  const viewerMay = (path: string) => VIEWER_PATHS.includes(path) || VIEWER_PREFIXES.some((prefix) => path.startsWith(prefix));
  api.use('*', async (c, next) => (c.get('role') !== 'viewer' || viewerMay(c.req.path) ? next() : c.json({ error: 'admin key required' }, 403)));
  const sync = createSync(join(config.dataDir, 'sync'));
  /** GET /sync lists the reading-state packages without their state; GET /sync/package?key= returns one whole. */
  api.get('/sync', (c) => c.json(sync.list()));
  api.get('/sync/package', (c) => {
    const pkg = sync.get(c.req.query('key') ?? '');
    return pkg ? c.json(pkg) : c.json({ error: 'no such package' }, 404);
  });
  /** PATCH /sync/package  A `SyncPatch`: replaces the fields in `state`, keeps the rest. `409 {current}` when `baseRev` is not the package's revision. */
  api.patch('/sync/package', async (c) => {
    const patch = await jsonBody<Partial<SyncPatch>>(c);
    const isObject = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);
    if (typeof patch.key !== 'string' || typeof patch.version !== 'number' || !isObject(patch.ref) || !isObject(patch.state)) return c.json({ error: 'key, ref, version and state required' }, 400);
    const answer = await sync.patch(patch as SyncPatch, c.get('device')?.name ?? (c.get('role') === 'viewer' ? 'Web' : 'Admin'));
    return 'saved' in answer ? c.json(answer.saved) : c.json({ current: answer.current ?? null }, 409);
  });
  const hubAi = !!(config.hubAi.baseUrl && config.hubAi.model);
  const romm = config.romm.url ? new RommClient(rommTransport, config.romm.url, config.romm.token) : undefined;
  const hubRa = !!(config.ra.username && config.ra.apiKey);
  const hubSgdb = !!config.sgdb.apiKey;
  /** GET /session  The caller's role and the integrations the hub supplies. */
  api.get('/session', (c) => c.json({ role: c.get('role'), ai: hubAi, embeddingModel: hubAi ? config.hubAi.embeddingModel : '', romm: !!romm, ra: hubRa, sgdb: hubSgdb }));
  /**
   * GET /credentials  The hub's integration accounts, for a paired device to keep so its integrations work without the hub. Not for logins: a browser goes through the hub.
   * For AI, devices try /ai/hub first: the model may be reachable from the hub alone.
   */
  api.get('/credentials', (c) => c.json({ romm: romm && config.romm.token ? config.romm : undefined, ra: hubRa ? config.ra : undefined, sgdb: hubSgdb ? config.sgdb : undefined, ai: hubAi ? config.hubAi : undefined }, 200, { 'cache-control': 'no-store' }));
  const rommMatches = new Map<string, Promise<RommRom | undefined>>();
  /** GET /romm/match?title=  The RomM game for a title (core's name matching): `{name, coverUrl?, url}`, `404` when none, `501` without ROMM_URL. */
  api.get('/romm/match', async (c) => {
    const title = c.req.query('title')?.trim();
    if (!romm) return c.json({ error: 'RomM is not configured' }, 501);
    if (!title) return c.json({ error: 'title required' }, 400);
    if (!rommMatches.has(title)) rommMatches.set(title, romm.findRom(title).catch((e) => { rommMatches.delete(title); throw e; }));
    const rom = await rommMatches.get(title);
    return rom ? c.json({ name: rom.name, coverUrl: rom.coverSmallUrl, url: `${romm.base}/rom/${rom.id}` }) : c.json({ error: 'not in RomM' }, 404);
  });
  const ROMM_API = ['/api/platforms', '/api/collections', '/api/collections/smart', '/api/roms'];
  /** GET /romm/api/... (the calls core's RommClient browses with, answered with the hub's token) and GET /romm/assets/... (covers). */
  api.get('/romm/*', async (c) => {
    if (!romm) return c.json({ error: 'RomM is not configured' }, 501);
    const { pathname, search } = new URL(c.req.url);
    const path = pathname.slice('/api/v1/romm'.length);
    const isApi = ROMM_API.includes(path);
    if (!isApi && !path.startsWith('/assets/')) return c.notFound();
    // Covers are public. Sending no token with them keeps an encoded `../` from reaching RomM's API with it.
    const answer = await fetch(`${romm.base}${path}${search}`, { headers: isApi && config.romm.token ? { authorization: `Bearer ${config.romm.token}` } : {}, signal: AbortSignal.timeout(config.fetchTimeoutMs) });
    // RomM refusing the hub's token must not read as the caller's own login being refused.
    const status = answer.status === 401 || answer.status === 403 ? 502 : answer.status;
    return new Response(answer.body, { status, headers: { 'content-type': answer.headers.get('content-type') ?? 'application/octet-stream', ...(!isApi && answer.ok ? { 'cache-control': 'private, max-age=86400' } : {}) } });
  });
  const RA_API = ['API_GetGameInfoAndUserProgress', 'API_GetUserProfile', 'API_GetGameList', 'API_GetGame'];
  /** GET /ra/{endpoint}.php  The RetroAchievements calls core's client makes, with the hub's account filled in. */
  api.get('/ra/:endpoint', async (c) => {
    if (!hubRa) return c.json({ error: 'RetroAchievements is not configured' }, 501);
    const endpoint = c.req.param('endpoint').replace(/\.php$/, '');
    if (!RA_API.includes(endpoint)) return c.notFound();
    const { username, apiKey } = config.ra;
    const query = { ...c.req.query(), z: username, y: apiKey, ...(c.req.query('u') !== undefined ? { u: username } : {}) };
    const answer = await fetch(`https://retroachievements.org/API/${endpoint}.php?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(config.fetchTimeoutMs) });
    return new Response(answer.body, { status: answer.status === 401 ? 502 : answer.status, headers: { 'content-type': 'application/json' } });
  });
  const SGDB_PATH = /^\/(search\/autocomplete\/[^/]+|grids\/(game|steam)\/\d+)$/;
  /** GET /sgdb/...  The SteamGridDB calls core's client makes, with the hub's key. */
  api.get('/sgdb/*', async (c) => {
    if (!hubSgdb) return c.json({ error: 'SteamGridDB is not configured' }, 501);
    const { pathname, search } = new URL(c.req.url);
    const path = pathname.slice('/api/v1/sgdb'.length);
    if (!SGDB_PATH.test(path)) return c.notFound();
    const answer = await fetch(`https://www.steamgriddb.com/api/v2${path}${search}`, { headers: { authorization: `Bearer ${config.sgdb.apiKey}` }, signal: AbortSignal.timeout(config.fetchTimeoutMs) });
    return new Response(answer.body, { status: answer.status === 401 ? 502 : answer.status, headers: { 'content-type': 'application/json' } });
  });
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
    return c.json({ ok: true, ytdlp, ai: config.aiBaseUrls.length > 0, device: c.get('device')?.name ?? null });
  });

  const upstream = createUpstream(config, fetchers, emit);

  /**
   * GET /proxy?url=[&bytes=1]  Allowlisted GET. Cloudflare hosts go through headless Chromium (see browser.ts); others use a
   * public-address-only fetch. `bytes=1` asks for the raw body (images); for Chromium hosts that is the network response, not the rendered DOM.
   * Successful answers are cached on disk, shared by all keys and devices; `fresh=1` skips the cached copy and replaces it.
   */
  api.get('/proxy', async (c) => {
    const raw = c.req.query('url');
    if (!raw) return c.json({ error: 'url required' }, 400);
    let url: URL;
    try { url = new URL(raw); } catch { return c.json({ error: 'bad url' }, 400); }
    const { response, outcome } = await upstream.get(url, c.req.query('bytes') === '1', c.req.query('fresh') === '1');
    c.set('cache', outcome);
    return new Response(new Uint8Array(response.body), { status: response.status, headers: { 'content-type': response.type, ...(response.finalUrl ? { 'x-final-url': response.finalUrl } : {}) } });
  });

  const archives = createArchives(join(config.dataDir, 'archives'));
  const providers = createProviders(upstream.http);
  const precache = createPrecache(upstream, archives, () => config.browserImageConcurrency, emit, config.jobWorkers);
  // A deploy that changes a parser stamp hides every older archive from devices; rebuild them from the cached pages.
  // Hubs up to 0.3.0-rc.4 archived the Pokédex, which the apps now ship.
  void archives.remove('pokedex:national').then(() => archives.list()).then((infos) => {
    infos.filter((info) => info.parser !== PARSER_STAMPS[info.ref.provider]).forEach((info) => precache.enqueue(info.ref, HUB));
  });
  const archiveKey = (c: Context) => c.req.query('key') ?? '';

  /**
   * Guide archives: gzip files of parsed guides, uploaded by a device or built here by precache. Any paired device may list, upload and
   * download them, and ask for one to be built. Downloads are cut into chunks by the caller (`start` inclusive, `end` exclusive) so a slow link makes steady progress.
   */
  api.get('/archives', async (c) => c.json(await archives.list()));
  api.get('/archives/info', async (c) => {
    const info = await archives.info(archiveKey(c));
    return info ? c.json(info) : c.json({ error: 'no such archive' }, 404);
  });
  api.get('/archives/chunk', async (c) => {
    const info = await archives.info(archiveKey(c));
    const start = Number(c.req.query('start'));
    const end = Number(c.req.query('end'));
    if (!info) return c.json({ error: 'no such archive' }, 404);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end <= start || end > info.bytes) return c.json({ error: 'bad range' }, 400);
    return new Response(new Uint8Array(await archives.chunk(info.key, start, end)), { headers: { 'content-type': 'application/octet-stream' } });
  });
  /**
   * PUT /archives  Body: the gzip; header `x-archive-ref`: the guide's GuideRef as URI-encoded JSON; optional `x-archive-parser`: the
   * device's parser stamp. Replaces an earlier archive of the same guide.
   */
  api.put('/archives', async (c) => {
    let ref: GuideRef;
    try { ref = JSON.parse(decodeURIComponent(c.req.header('x-archive-ref') ?? '')); } catch { return c.json({ error: 'x-archive-ref must be the guide ref as JSON' }, 400); }
    if (typeof ref?.provider !== 'string' || typeof ref?.id !== 'string') return c.json({ error: 'x-archive-ref needs provider and id' }, 400);
    const info = await archives.put(ref, Buffer.from(await c.req.arrayBuffer()), c.req.header('x-archive-parser'));
    if (!info) return c.json({ error: 'body is not gzip' }, 400);
    emit('archive.put', { key: info.key, bytes: info.bytes });
    return c.json(info, 201);
  });
  api.delete('/archives', admin, async (c) => {
    const key = archiveKey(c);
    if (!(await archives.remove(key))) return c.json({ error: 'no such archive' }, 404);
    emit('archive.delete', { key });
    return c.body(null, 204);
  });
  /** POST /archives/build {ref}  A device just fetched this guide through /proxy: archive it from the cache, fetching only what is missing. */
  api.post('/archives/build', async (c) => {
    const { ref } = await jsonBody<{ ref?: GuideRef }>(c);
    if (!ref || !providers.some((known) => known.id === ref.provider)) return c.json({ error: 'ref with a known provider required' }, 400);
    return c.json(precache.enqueue(ref, c.get('device')?.name ?? (c.get('role') === 'viewer' ? 'Web' : HUB)), 202);
  });

  /** GET /jobs  Archive-build jobs since start, oldest first, each with its `source` (device name or "Hub"). */
  api.get('/jobs', (c) => c.json(precache.list()));

  api.use('/hub/*', admin);

  /** GET /hub/guides  The guides the cache holds, as `wh` names them. */
  api.get('/hub/guides', async (c) => c.json(await cachedGuides(upstream, archives)));

  /** GET /hub/guides/info?name=  What building that guide from the cache would give, and its archive if it has one. */
  api.get('/hub/guides/info', async (c) => {
    const found = (await cachedGuides(upstream, archives)).find((guide) => guide.name === c.req.query('name'));
    if (!found) return c.json({ error: 'no such guide' }, 404);
    const archive = await archives.info(`${found.ref.provider}:${found.ref.id}`);
    const built = await precache.read(found.ref, true).then(({ content, failed }) => ({ pages: content.kind === 'pages' ? content.pages.length : 1, images: imageUrls(content).length - failed.length, missingImages: failed }), (e: Error) => ({ error: e.message }));
    return c.json({ ...found, archive, ...built });
  });

  /** POST /hub/build {name} or {all: true}  Queues archive builds from the cache alone; `all` takes every guide without a current archive. */
  api.post('/hub/build', async (c) => {
    const { name, all } = await jsonBody<{ name?: string; all?: boolean }>(c);
    const chosen = (await cachedGuides(upstream, archives)).filter((guide) => (all ? guide.state !== 'built' : guide.name === name));
    if (!all && !chosen.length) return c.json({ error: 'no such guide' }, 404);
    for (const guide of chosen) precache.enqueue(guide.ref, 'wh', true);
    return c.json(chosen.map((guide) => guide.name), 202);
  });
  api.get('/hub/sources', (c) => c.json(providers.map(({ id, name }) => ({ id, name }))));
  api.get('/hub/metrics', (c) => c.json(metrics.snapshot()));

  api.get('/cache', admin, async (c) => c.json(await upstream.cache.stats()));
  api.delete('/cache', admin, async (c) => { await upstream.cache.purge(); return c.json(await upstream.cache.stats()); });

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
    const patch = await jsonBody(c);
    const invalid = await settings.update(patch);
    if (invalid) return c.json({ error: invalid }, 400);
    retune();
    emit('settings.change', { fields: patch });
    return c.json(settings.current());
  });

  /** POST /media/resolve {url}  Metadata + direct stream URLs via yt-dlp, limited to MEDIA_ALLOW_HOSTS. yt-dlp is Python, so it cannot run on-device. */
  api.post('/media/resolve', async (c) => {
    const { url } = await jsonBody<{ url?: string }>(c);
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

  const forwardAi = async (endpoint: 'chat/completions' | 'embeddings', base: string, apiKey: string | undefined, body: Record<string, unknown>) => {
    const upstream = await fetch(`${base}/${endpoint}`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(config.aiTimeoutMs),
      headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
      body: JSON.stringify(body),
    });
    return new Response(upstream.body, { status: upstream.status, headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' } });
  };
  /**
   * POST /ai/chat  Optional passthrough so a browser can reach a self-hosted OpenAI-compatible endpoint without CORS setup.
   * Body: {baseUrl, apiKey?, ...openai chat body}. baseUrl must exactly match AI_ALLOW_BASE_URLS. The key is forwarded, never stored or logged.
   * Streams SSE through untouched.
   */
  api.post('/ai/chat', async (c) => {
    const { baseUrl, apiKey, ...chatBody } = await jsonBody<{ baseUrl?: string; apiKey?: string } & Record<string, unknown>>(c);
    const base = baseUrl?.replace(/\/+$/, '') ?? '';
    if (!config.aiBaseUrls.includes(base)) return c.json({ error: 'baseUrl not allowed' }, 403);
    return forwardAi('chat/completions', base, apiKey, chatBody);
  });
  /** POST /ai/hub/chat/completions  OpenAI chat body, answered by the hub's own model (OPENAI_*): its key and model are filled in here. For connected apps and the web app. */
  api.post('/ai/hub/chat/completions', async (c) => {
    if (!hubAi) return c.json({ error: 'hub AI is not configured' }, 501);
    return forwardAi('chat/completions', config.hubAi.baseUrl, config.hubAi.apiKey, { ...(await jsonBody<Record<string, unknown>>(c)), model: config.hubAi.model });
  });
  /** POST /ai/hub/embeddings  OpenAI embeddings body, answered by OPENAI_EMBEDDING_MODEL on the same server. */
  api.post('/ai/hub/embeddings', async (c) => {
    if (!hubAi || !config.hubAi.embeddingModel) return c.json({ error: 'hub embedding model is not configured' }, 501);
    return forwardAi('embeddings', config.hubAi.baseUrl, config.hubAi.apiKey, { ...(await jsonBody<Record<string, unknown>>(c)), model: config.hubAi.embeddingModel });
  });

  const app = new Hono<{ Variables: Variables }>();
  // Liveness only: no auth, no body, nothing about the deployment. For the container healthcheck and uptime monitors.
  app.get('/healthz', (c) => c.text('ok'));
  // Ahead of every route: the web app, guide pages and the Pokédex's CSVs are text, often fetched over a slow link.
  app.use(compress());
  // The admin page: static files, no auth (its data calls carry the session or key). Registered before the request log so loading it is not logged or counted.
  app.get('/', (c) => c.redirect('/admin'));
  app.get('/admin', serveStatic({ root: config.uiDir, path: 'hub.html' }));
  // The installable app. `/app/` is its service worker's scope, so the page above stays outside it.
  app.get('/app', (c) => c.redirect('/app/'));
  app.get('/app/', serveStatic({ root: config.uiDir, path: 'app.html' }));
  for (const file of ['app/sw.js', 'app/manifest.webmanifest']) app.get(`/${file}`, serveStatic({ root: config.uiDir, path: file }));
  app.get('/assets/*', serveStatic({ root: config.uiDir }));
  for (const file of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest']) app.get(`/${file}`, serveStatic({ root: config.uiDir, path: file }));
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

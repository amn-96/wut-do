import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSET_LIMITS, PARSER_STAMPS, createProviders, fetchAssets, imageUrls, unpackArchive } from '@wutdo/core';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const ADMIN = 'A'.repeat(43);
const ZD = 'https://www.zeldadungeon.net';
const PAGES: Record<string, string> = {
  [`${ZD}/`]: '<ul id="menu-games"><li><a href="/zelda-test-walkthrough/">Test Quest</a></li></ul>',
  [`${ZD}/zelda-test-walkthrough/`]: `<div class="page-content"><p>Intro</p><ul><li><a href="${ZD}/zelda-test-walkthrough/one/">One</a></li><li><a href="${ZD}/zelda-test-walkthrough/two/">Two</a></li></ul></div>`,
  [`${ZD}/zelda-test-walkthrough/one/`]: `<div class="page-content"><p>One</p><img src="${ZD}/a.png"></div>`,
  [`${ZD}/zelda-test-walkthrough/two/`]: `<div class="page-content"><p>Two</p><img src="${ZD}/b.png"><img src="${ZD}/gone.png"></div>`,
};

function hub(env: Record<string, string> = {}) {
  const config = loadConfig({ API_KEYS: ADMIN, DATA_DIR: mkdtempSync(join(tmpdir(), 'hub-')), TRUSTED_PROXY: '1', ...env });
  const upstream: string[] = [];
  const lines: string[] = [];
  const browser = {
    get: async (url: string) => { upstream.push(url); return { status: 200, text: PAGES[url] ?? '<html></html>', url }; },
    getBytes: async (url: string) => { upstream.push(url); return url.endsWith('gone.png') ? { status: 404, type: 'text/plain', bytes: Buffer.from('no') } : { status: 200, type: 'image/png', bytes: Buffer.from([1, 2, 3]) }; },
  };
  const app = createApp(config, { browser, plain: async (url: URL) => ({ status: (upstream.push(url.href), 200), type: 'text/html', body: Buffer.from('<html></html>'), url: 'u' }) }, (line) => lines.push(line));
  const ask = (path: string, key?: string, init: RequestInit = {}) =>
    app.request(`/api/v1${path}`, { ...init, headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': '9.9.9.9', ...(key ? { authorization: `Bearer ${key}` } : {}), ...init.headers } });
  const admin = async <T>(path: string, init?: RequestInit) => (await ask(path, ADMIN, init)).json() as Promise<T>;
  const events = (event: string) => lines.map((line) => JSON.parse(line)).filter((line) => line.event === event);
  return { app, ask, admin, upstream, events };
}

describe('hub search', () => {
  it('runs core providers through the cache: a repeat search is a hit and fetches nothing upstream', async () => {
    const { admin, upstream } = hub();
    const search = () => admin<Array<{ provider: string; games: Array<{ id: string }>; error?: string }>>('/hub/search?q=test');
    const first = await search();
    expect(first.find((hit) => hit.provider === 'zeldadungeon')?.games).toMatchObject([{ id: 'zelda-test-walkthrough', title: 'Test Quest' }]);
    const fetched = upstream.length;
    expect(await search()).toEqual(first);
    expect(upstream).toHaveLength(fetched);

    const metrics = await admin<{ cache: Record<string, number>; upstream: Record<string, { fetches: number; byStatus: Record<string, number> }> }>('/hub/metrics');
    expect(metrics.cache.hit).toBeGreaterThanOrEqual(1);
    expect(metrics.cache.miss).toBe(fetched);
    expect(metrics.upstream['www.zeldadungeon.net']).toMatchObject({ fetches: 1, byStatus: { 200: 1 } });
  });

  it('searches only the providers asked for, and lists them all', async () => {
    const { admin, upstream } = hub();
    const hits = await admin<Array<{ provider: string }>>('/hub/search?q=test&providers=zeldadungeon');
    expect(hits.map((hit) => hit.provider)).toEqual(['zeldadungeon']);
    expect(upstream.every((url) => url.startsWith(ZD))).toBe(true);
    expect((await admin<Array<{ id: string }>>('/hub/sources')).map((s) => s.id)).toContain('pixelguides');
  });

  it('lists a game\'s guides', async () => {
    const { admin } = hub();
    const params = new URLSearchParams({ provider: 'zeldadungeon', gameId: 'zelda-test-walkthrough', title: 'Test Quest', url: `${ZD}/zelda-test-walkthrough/` });
    expect(await admin(`/hub/guides?${params}`)).toMatchObject([{ id: 'zelda-test-walkthrough', primary: true }]);
  });
});

describe('hub precache', () => {
  it('runs up to NUM_JOB_WORKERS archive builds at once, the rest wait in order; fresh pre-caches stay one at a time', async () => {
    const statuses = async (env: Record<string, string>, path = '/archives/build') => {
      const { admin } = hub(env);
      for (const id of ['a', 'b', 'c']) {
        const ref = { provider: 'zeldadungeon', id, gameId: id, title: id, format: 'html', url: `${ZD}/${id}/` };
        await admin(path, { method: 'POST', body: JSON.stringify({ ref }), headers: { 'content-type': 'application/json' } });
      }
      return (await admin<Array<{ status: string }>>('/jobs')).map((job) => job.status === 'queued' ? 'queued' : 'started');
    };
    expect(await statuses({})).toEqual(['started', 'queued', 'queued']);
    expect(await statuses({ NUM_JOB_WORKERS: '2' })).toEqual(['started', 'started', 'queued']);
    expect(await statuses({ NUM_JOB_WORKERS: '2' }, '/hub/precache')).toEqual(['started', 'queued', 'queued']);
  });

  it('fetches the guide pages and every image into the cache and reports failures', async () => {
    const { admin, ask, upstream, events } = hub();
    const ref = { provider: 'zeldadungeon', id: 'zelda-test-walkthrough', gameId: 'zelda-test-walkthrough', title: 'Test Quest Walkthrough', format: 'html', url: `${ZD}/zelda-test-walkthrough/` };
    const queued = await ask('/hub/precache', ADMIN, { method: 'POST', body: JSON.stringify({ ref }), headers: { 'content-type': 'application/json' } });
    expect(queued.status).toBe(202);

    type Job = { status: string; pages: number; images: number; failed: string[] };
    let job: Job | undefined;
    do { await new Promise((resolve) => setTimeout(resolve, 100)); [job] = await admin<Job[]>('/jobs'); } while (job?.status !== 'done');
    expect(job).toMatchObject({ pages: 3, images: 2, failed: [`${ZD}/gone.png`] });
    expect(events('precache.start')).toMatchObject([{ provider: 'zeldadungeon', title: 'Test Quest Walkthrough' }]);
    expect(events('precache.done')).toMatchObject([{ pages: 3, images: 2, failed: 1 }]);

    const fetched = upstream.length;
    const asked = (url: string, bytes = false) => ask(`/proxy?url=${encodeURIComponent(url)}${bytes ? '&bytes=1' : ''}`, ADMIN);
    expect((await asked(`${ZD}/zelda-test-walkthrough/two/`)).status).toBe(200);
    expect((await asked(`${ZD}/a.png`, true)).headers.get('content-type')).toBe('image/png');
    expect(upstream).toHaveLength(fetched);
    expect((await admin<{ entries: number }>('/cache')).entries).toBe(5);

    const key = 'zeldadungeon:zelda-test-walkthrough';
    const { bytes } = await (await ask(`/archives/info?key=${key}`, ADMIN)).json();
    const gz = new Uint8Array(await (await ask(`/archives/chunk?key=${key}&start=0&end=${bytes}`, ADMIN)).arrayBuffer());
    const { ref: archived, content } = await unpackArchive(gz);
    expect(archived).toMatchObject({ provider: 'zeldadungeon', id: 'zelda-test-walkthrough' });
    expect(content.kind === 'pages' && content.pages).toHaveLength(3);
    expect(Object.keys(content.assets ?? {})).toHaveLength(2);
  });
});

describe('archive build', () => {
  const ref = { provider: 'zeldadungeon', id: 'zelda-test-walkthrough', gameId: 'zelda-test-walkthrough', title: 'Test Quest Walkthrough', format: 'html', url: `${ZD}/zelda-test-walkthrough/` } as const;
  const build = (ask: ReturnType<typeof hub>['ask']) =>
    ask('/archives/build', ADMIN, { method: 'POST', body: JSON.stringify({ ref }), headers: { 'content-type': 'application/json' } });
  const settle = async (admin: ReturnType<typeof hub>['admin']) => {
    type Job = { status: string; error?: string };
    let job: Job | undefined;
    do { await new Promise((resolve) => setTimeout(resolve, 50)); [job] = await admin<Job[]>('/jobs'); } while (job?.status === 'queued' || job?.status === 'running');
    return job!;
  };

  /** Fetches through /proxy the way a device in Auto or Server only mode does. */
  const device = (ask: ReturnType<typeof hub>['ask']) => {
    const proxied = (url: string, bytes = '') => ask(`/proxy?${bytes}url=${encodeURIComponent(url)}`, ADMIN);
    return {
      get: async (url: string) => { const res = await proxied(url); return { status: res.status, text: await res.text(), url }; },
      getBytes: async (url: string) => { const res = await proxied(url, 'bytes=1&'); return { status: res.status, type: res.headers.get('content-type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) }; },
    };
  };
  const archived = async (ask: ReturnType<typeof hub>['ask']) => {
    const info = await (await ask('/archives/info?key=zeldadungeon:zelda-test-walkthrough', ADMIN)).json();
    const gz = new Uint8Array(await (await ask(`/archives/chunk?key=${info.key}&start=0&end=${info.bytes}`, ADMIN)).arrayBuffer());
    return { info, content: (await unpackArchive(gz)).content };
  };

  it('archives a guide a device fetched through the proxy without asking the site again, even past the cache TTL', async () => {
    const { ask, admin, upstream } = hub({ CACHE_PAGE_TTL_HOURS: '0', CACHE_IMAGE_TTL_HOURS: '0' });
    const http = device(ask);
    const guide = await createProviders(http).find((provider) => provider.id === 'zeldadungeon')!.fetchGuide(ref);
    await fetchAssets(http, imageUrls(guide), DEFAULT_ASSET_LIMITS);
    const fetched = upstream.length;

    expect((await build(ask)).status).toBe(202);
    expect(await settle(admin)).toMatchObject({ status: 'done' });
    expect(upstream.slice(fetched)).toEqual([`${ZD}/gone.png`]);
    const { info, content } = await archived(ask);
    expect(info.parser).toBe(PARSER_STAMPS.zeldadungeon);
    expect(Object.keys(content.assets ?? {})).toHaveLength(2);
  });

  it('fetches only what the cache is missing', async () => {
    const { ask, admin, upstream } = hub();
    const http = device(ask);
    await http.get(`${ZD}/zelda-test-walkthrough/`);
    await http.get(`${ZD}/zelda-test-walkthrough/one/`);
    const fetched = upstream.length;

    await build(ask);
    expect(await settle(admin)).toMatchObject({ status: 'done' });
    expect(upstream.slice(fetched).sort()).toEqual([`${ZD}/a.png`, `${ZD}/b.png`, `${ZD}/gone.png`, `${ZD}/zelda-test-walkthrough/two/`]);
    expect((await archived(ask)).content).toMatchObject({ kind: 'pages', pages: { length: 3 } });
  });
});

describe('hub access', () => {
  it('refuses device keys on every /hub route', async () => {
    const { ask, admin } = hub();
    const { code } = await admin<{ code: string }>('/pair/code', { method: 'POST' });
    const { key } = (await (await ask('/pair', undefined, { method: 'POST', body: JSON.stringify({ code, name: 'Duo' }), headers: { 'content-type': 'application/json' } })).json()) as { key: string };
    for (const [path, init] of [['/hub/search?q=x', {}], ['/hub/guides', {}], ['/hub/precache', { method: 'POST', body: '{}' }], ['/hub/metrics', {}]] as const) {
      expect((await ask(path, key, init)).status, path).toBe(403);
    }
  });

  it('serves the admin page and its assets without a key', async () => {
    const uiDir = mkdtempSync(join(tmpdir(), 'ui-'));
    mkdirSync(join(uiDir, 'assets'));
    writeFileSync(join(uiDir, 'hub.html'), '<title>hub page</title>');
    writeFileSync(join(uiDir, 'assets', 'hub.js'), 'console.log(1)');
    const { app } = hub({ UI_DIR: uiDir });
    const page = await app.request('/admin');
    expect([page.status, await page.text()]).toEqual([200, '<title>hub page</title>']);
    const root = await app.request('/');
    expect([root.status, root.headers.get('location')]).toEqual([302, '/admin']);
    for (const path of ['/library', '/in-progress', '/reader/gamefaqs/55027']) expect((await app.request(path)).status, path).toBe(404);
    expect((await app.request('/assets/hub.js')).status).toBe(200);
    writeFileSync(join(uiDir, 'app.html'), '<title>app</title>');
    expect((await app.request('/app')).headers.get('location')).toBe('/app/');
    expect(await (await app.request('/app/')).text()).toBe('<title>app</title>');
    expect((await app.request('/api/v1/hub/metrics', { headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': '9.9.9.9' } })).status).toBe(401);
  });

  it('a login may do what a device does, and no admin work', async () => {
    const { ask } = hub({ HUB_USER: 'me', HUB_PASSWORD: 'pw' });
    const json = { 'content-type': 'application/json' };
    expect((await ask('/login', undefined, { method: 'POST', body: JSON.stringify({ user: 'me', password: 'nope' }), headers: json })).status).toBe(401);
    const ok = await ask('/login', undefined, { method: 'POST', body: JSON.stringify({ user: 'me', password: 'pw' }), headers: json });
    expect(ok.status).toBe(204);
    const cookie = ok.headers.get('set-cookie')!.split(';')[0]!;
    const asViewer = (path: string, init: RequestInit = {}) => ask(path, undefined, { ...init, headers: { cookie, ...init.headers } });
    expect(await (await asViewer('/session')).json()).toEqual({ role: 'viewer', ai: false, embeddingModel: '', romm: false, ra: false });
    for (const path of ['/archives', '/jobs', '/health', '/proxy?url=https://www.zeldadungeon.net/']) expect((await asViewer(path)).status, path).toBe(200);
    for (const [path, init] of [['/hub/metrics', {}], ['/devices', {}], ['/cache', { method: 'DELETE' }], ['/settings', {}], ['/pair/code', { method: 'POST' }]] as const) {
      expect((await asViewer(path, init)).status, path).toBe(403);
    }
    expect((await ask('/session', undefined, { headers: { cookie: `${cookie.split('=')[0]}=forged` } })).status).toBe(401);
  });

  it('lets only the admin key delete an archive', async () => {
    const json = { 'content-type': 'application/json' };
    const { ask, admin } = hub({ HUB_USER: 'me', HUB_PASSWORD: 'pw' });
    const ref = { provider: 'zeldadungeon', id: 'test' };
    await ask('/archives', ADMIN, { method: 'PUT', body: new Uint8Array([0x1f, 0x8b, 0]), headers: { 'x-archive-ref': encodeURIComponent(JSON.stringify(ref)) } });
    const { code } = await admin<{ code: string }>('/pair/code', { method: 'POST' });
    const { key } = (await (await ask('/pair', undefined, { method: 'POST', body: JSON.stringify({ code, name: 'Duo' }), headers: json })).json()) as { key: string };
    const cookie = (await ask('/login', undefined, { method: 'POST', body: JSON.stringify({ user: 'me', password: 'pw' }), headers: json })).headers.get('set-cookie')!.split(';')[0]!;
    const target = '/archives?key=zeldadungeon:test';
    expect((await ask(target, key, { method: 'DELETE' })).status).toBe(403);
    expect((await ask(target, undefined, { method: 'DELETE', headers: { cookie } })).status).toBe(403);
    expect(await admin('/archives')).toHaveLength(1);

    expect((await ask(target, ADMIN, { method: 'DELETE' })).status).toBe(204);
    expect(await admin('/archives')).toEqual([]);
    expect((await ask('/archives/info?key=zeldadungeon:test', ADMIN)).status).toBe(404);
    expect((await ask(target, ADMIN, { method: 'DELETE' })).status).toBe(404);
  });

  it('login is off without HUB_PASSWORD', async () => {
    expect((await hub().ask('/login', undefined, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(501);
  });

  it('jobs name who asked: the device, or Hub', async () => {
    const { ask, admin } = hub();
    const { code } = await admin<{ code: string }>('/pair/code', { method: 'POST' });
    const { key } = (await (await ask('/pair', undefined, { method: 'POST', body: JSON.stringify({ code, name: 'Duo' }), headers: { 'content-type': 'application/json' } })).json()) as { key: string };
    const body = (id: string) => ({ method: 'POST', body: JSON.stringify({ ref: { provider: 'zeldadungeon', id, gameId: id, title: id, format: 'html', url: `${ZD}/${id}/` } }), headers: { 'content-type': 'application/json' } });
    await ask('/archives/build', key, body('a'));
    await admin('/hub/precache', body('b'));
    expect((await admin<Array<{ source: string }>>('/jobs')).map((job) => job.source)).toEqual(['Duo', 'Hub']);
  });

  it('a login may ask the hub\'s own AI model, which gets the hub\'s key and model', async () => {
    const seen: Array<{ url: string; auth: string | null; body: { model: string } }> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      seen.push({ url, auth: new Headers(init.headers).get('authorization'), body: JSON.parse(String(init.body)) });
      return new Response('{"choices":[]}', { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const { ask } = hub({ HUB_USER: 'me', HUB_PASSWORD: 'pw', OPENAI_BASE_URL: 'http://ai.test/v1/', OPENAI_API_KEY: 'sk-hub', OPENAI_MODEL: 'm1', OPENAI_EMBEDDING_MODEL: 'e1' });
      const json = { 'content-type': 'application/json' };
      const cookie = (await ask('/login', undefined, { method: 'POST', body: JSON.stringify({ user: 'me', password: 'pw' }), headers: json })).headers.get('set-cookie')!.split(';')[0]!;
      expect(await (await ask('/session', undefined, { headers: { cookie } })).json()).toEqual({ role: 'viewer', ai: true, embeddingModel: 'e1', romm: false, ra: false });
      const res = await ask('/ai/hub/chat/completions', undefined, { method: 'POST', body: JSON.stringify({ model: 'x', messages: [] }), headers: { cookie, ...json } });
      expect(res.status).toBe(200);
      expect((await ask('/ai/hub/embeddings', undefined, { method: 'POST', body: JSON.stringify({ model: 'x', input: ['q'] }), headers: { cookie, ...json } })).status).toBe(200);
      expect(seen).toEqual([
        { url: 'http://ai.test/v1/chat/completions', auth: 'Bearer sk-hub', body: { model: 'm1', messages: [] } },
        { url: 'http://ai.test/v1/embeddings', auth: 'Bearer sk-hub', body: { model: 'e1', input: ['q'] } },
      ]);
    } finally {
      globalThis.fetch = realFetch;
    }
    expect((await hub().ask('/ai/hub/chat/completions', ADMIN, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(501);
    expect((await hub({ OPENAI_BASE_URL: 'http://ai.test/v1', OPENAI_MODEL: 'm1' }).ask('/ai/hub/embeddings', ADMIN, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } })).status).toBe(501);
  });

  it('matches a game title in RomM with the hub\'s token, and links its page', async () => {
    const asked: Array<{ url: string; auth: string | null }> = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      asked.push({ url, auth: new Headers(init.headers).get('authorization') });
      return new Response(JSON.stringify({ items: [{ id: 7, name: 'Chrono Trigger', fs_name_no_tags: 'Chrono Trigger', platform_display_name: 'SNES', platform_slug: 'snes', path_cover_small: '/assets/ct.png' }] }));
    }) as typeof fetch;
    try {
      const { admin } = hub({ ROMM_URL: 'http://romm.test/', ROMM_API_TOKEN: 'rt' });
      expect(await admin('/romm/match?title=Chrono%20Trigger')).toEqual({ name: 'Chrono Trigger', coverUrl: 'http://romm.test/assets/ct.png', url: 'http://romm.test/rom/7' });
      await admin('/romm/match?title=Chrono%20Trigger');
      expect(asked).toHaveLength(1);
      expect(asked[0]!.auth).toBe('Bearer rt');
    } finally {
      globalThis.fetch = realFetch;
    }
    expect((await hub().ask('/romm/match?title=x', ADMIN)).status).toBe(501);
  });

  it('hands the hub\'s accounts to a paired device but not to a login', async () => {
    const json = { 'content-type': 'application/json' };
    const { ask, admin } = hub({ HUB_USER: 'me', HUB_PASSWORD: 'pw', ROMM_URL: 'http://romm.test', ROMM_API_TOKEN: 'rt', OPENAI_BASE_URL: 'http://ai.test/v1', OPENAI_MODEL: 'm1' });
    const { code } = await admin<{ code: string }>('/pair/code', { method: 'POST' });
    const { key } = (await (await ask('/pair', undefined, { method: 'POST', body: JSON.stringify({ code, name: 'Duo' }), headers: json })).json()) as { key: string };
    expect(await (await ask('/credentials', key)).json()).toEqual({ romm: { url: 'http://romm.test', token: 'rt' }, ai: { baseUrl: 'http://ai.test/v1', apiKey: '', model: 'm1', embeddingModel: '' } });
    const cookie = (await ask('/login', undefined, { method: 'POST', body: JSON.stringify({ user: 'me', password: 'pw' }), headers: json })).headers.get('set-cookie')!.split(';')[0]!;
    expect((await ask('/credentials', undefined, { headers: { cookie } })).status).toBe(403);
  });

  it('refuses every API call that did not arrive over https, before looking at keys or codes', async () => {
    const { ask, admin, app } = hub();
    const { code } = await admin<{ code: string }>('/pair/code', { method: 'POST' });
    const pair = { method: 'POST', body: JSON.stringify({ code, name: 'Duo' }) };
    for (const proto of ['http', 'https, http']) {
      const headers = { 'content-type': 'application/json', 'x-forwarded-proto': proto };
      expect((await ask('/pair', undefined, { ...pair, headers })).status).toBe(426);
      expect((await ask('/archives', ADMIN, { headers })).status).toBe(426);
    }
    expect((await app.request('/api/v1/archives', { headers: { authorization: `Bearer ${ADMIN}`, 'x-forwarded-for': '9.9.9.9' } })).status).toBe(426);
    expect((await app.request('/healthz')).status).toBe(200);
    expect((await ask('/pair', undefined, { ...pair, headers: { 'content-type': 'application/json' } })).status).toBe(200);
  });

  it('without a proxy only this machine may connect, whatever the headers claim', async () => {
    const { app } = hub({ TRUSTED_PROXY: '0' });
    const from = async (remoteAddress: string) =>
      (await app.request('/api/v1/archives', { headers: { authorization: `Bearer ${ADMIN}`, 'x-forwarded-proto': 'https' } }, { incoming: { socket: { remoteAddress } } })).status;
    expect(await from('127.0.0.1')).toBe(200);
    expect(await from('::1')).toBe(200);
    expect(await from('192.168.1.5')).toBe(426);
  });

  it('answers RomM and RetroAchievements calls with the hub\'s accounts without revealing them', async () => {
    const asked: Array<{ url: URL; auth: string | null }> = [];
    let status = 200;
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      asked.push({ url: new URL(url), auth: new Headers(init.headers).get('authorization') });
      return new Response('[]', { status, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    try {
      const { ask, admin } = hub({ ROMM_URL: 'http://romm.test/', ROMM_API_TOKEN: 'romm-secret', RA_USERNAME: 'hubuser', RA_API_KEY: 'ra-secret' });
      const { code } = await admin<{ code: string }>('/pair/code', { method: 'POST' });
      const { key } = (await (await ask('/pair', undefined, { method: 'POST', body: JSON.stringify({ code, name: 'Duo' }), headers: { 'content-type': 'application/json' } })).json()) as { key: string };
      const session = await (await ask('/session', key)).text();
      expect(JSON.parse(session)).toEqual({ role: 'device', ai: false, embeddingModel: '', romm: true, ra: true });

      expect((await ask('/romm/api/roms?search_term=zelda&limit=5', key)).status).toBe(200);
      expect(asked.at(-1)).toMatchObject({ url: { href: 'http://romm.test/api/roms?search_term=zelda&limit=5' }, auth: 'Bearer romm-secret' });
      await ask('/romm/assets/cover.png?ts=1', key);
      expect(asked.at(-1)).toMatchObject({ url: { href: 'http://romm.test/assets/cover.png?ts=1' }, auth: null });

      await ask('/ra/API_GetGameInfoAndUserProgress.php?g=1&u=hub&z=hub&y=', key);
      expect(Object.fromEntries(asked.at(-1)!.url.searchParams)).toEqual({ g: '1', u: 'hubuser', z: 'hubuser', y: 'ra-secret' });

      const calls = asked.length;
      for (const path of ['/romm/api/users', '/romm/assets/../api/users', '/ra/API_GetUserSummary.php']) expect((await ask(path, key)).status, path).toBe(404);
      expect((await ask('/romm/api/roms')).status).toBe(401);
      expect(asked).toHaveLength(calls);

      status = 401;
      for (const path of ['/romm/api/roms', '/ra/API_GetGame.php?i=1']) expect((await ask(path, key)).status, path).toBe(502);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

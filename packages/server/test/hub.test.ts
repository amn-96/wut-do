import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/auth.js';
import { type GuideRef, PARSER_STAMPS } from '@wutdo/core';
import { createApp } from '../src/app.js';
import { createArchives } from '../src/archives.js';
import { loadConfig } from '../src/config.js';
import { HttpError, assertAllowed, isBlockedAddress, safeGet } from '../src/guard.js';

const KEY_A = 'A'.repeat(43);
const KEY_B = 'B'.repeat(43);

type FakeBrowser = Parameters<typeof createApp>[1]['browser'];

function hub(env: Record<string, string> = {}, fake?: FakeBrowser) {
  const config = loadConfig({ API_KEYS: `${KEY_A},${KEY_B}`, DATA_DIR: mkdtempSync(join(tmpdir(), 'hub-')), TRUSTED_PROXY: '1', AI_ALLOW_BASE_URLS: 'http://ollama.lan:11434/v1', ...env });
  const calls: string[] = [];
  const lines: string[] = [];
  const browser = { get: async (url: string) => { calls.push(url); return { status: 200, text: '<html>guide</html>', url }; }, getBytes: async () => ({ status: 200, type: 'image/png', bytes: Buffer.from([1, 2]) }) };
  const plain = async () => ({ status: 200, type: 'image/png', body: Buffer.from([3]), url: 'u' });
  const app = createApp(config, { browser: fake ?? browser, plain }, (line) => lines.push(line));
  const ask = (path: string, key: string | undefined, init: RequestInit = {}, ip = '9.9.9.9') =>
    app.request(`/api/v1${path}`, { ...init, headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': ip, ...(key ? { authorization: `Bearer ${key}` } : {}), ...init.headers } });
  return { app, ask, calls, lines };
}

describe('config', () => {
  it('refuses to start without keys or with a short one', () => {
    expect(() => loadConfig({})).toThrow(/No API keys/);
    expect(() => loadConfig({ API_KEYS: 'short' })).toThrow(/shorter than 43/);
  });

  it('creates a key file on first start and reuses it afterwards', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'hub-')), 'secrets', 'api_keys.txt');
    const first = loadConfig({ API_KEYS_FILE: file }).apiKeys;
    expect(first).toHaveLength(1);
    expect(readFileSync(file, 'utf8').trim()).toBe(first[0]);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(loadConfig({ API_KEYS_FILE: file }).apiKeys).toEqual(first);
  });

  it('uses API_KEYS alone when the key file is absent, without creating one', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'hub-')), 'api_keys.txt');
    expect(loadConfig({ API_KEYS: KEY_A, API_KEYS_FILE: file }).apiKeys).toEqual([KEY_A]);
    expect(existsSync(file)).toBe(false);
  });
});

describe('auth', () => {
  it('rejects a missing, wrong or malformed key and accepts every key in the list', async () => {
    const { ask } = hub();
    expect((await ask('/health', undefined)).status).toBe(401);
    expect((await ask('/health', 'C'.repeat(43))).status).toBe(401);
    expect((await ask('/health', KEY_A, { headers: { authorization: `Basic ${KEY_A}` } })).status).toBe(401);
    expect((await ask('/health', KEY_A)).status).toBe(200);
    expect((await ask('/health', KEY_B)).status).toBe(200);
  });
  it('protects every endpoint, and leaves only the bare liveness check open', async () => {
    const { app, ask } = hub();
    for (const [path, init] of [['/proxy?url=https://gamefaqs.gamespot.com/', {}], ['/media/resolve', { method: 'POST', body: '{}' }], ['/ai/chat', { method: 'POST', body: '{}' }]] as const) {
      expect((await ask(path, undefined, init)).status).toBe(401);
    }
    const live = await app.request('/healthz');
    expect([live.status, await live.text()]).toEqual([200, 'ok']);
  });
  it('throttles an IP after repeated failures, even when it then sends a good key', async () => {
    const { ask } = hub({ AUTH_FAILURES_PER_10_MIN: '3' });
    for (let i = 0; i < 3; i++) expect((await ask('/health', 'bad', {}, '6.6.6.6')).status).toBe(401);
    expect((await ask('/health', KEY_A, {}, '6.6.6.6')).status).toBe(429);
    expect((await ask('/health', KEY_A, {}, '7.7.7.7')).status).toBe(200);
  });
  it('does not log keys or headers', async () => {
    const { ask, lines } = hub();
    await ask('/health', KEY_A);
    await ask('/health', 'wrong-secret-value');
    expect(lines.join('\n')).not.toMatch(new RegExp(`${KEY_A}|wrong-secret-value|authorization`, 'i'));
    expect(JSON.parse(lines[0]!)).toMatchObject({ path: '/api/v1/health', status: 200 });
  });
  it('limits per client IP taken from X-Forwarded-For (behind one trusted proxy)', async () => {
    const { ask } = hub({ TRUSTED_PROXY: '1', RATE_BURST: '1', RATE_PER_MIN: '1' });
    expect((await ask('/health', KEY_A, {}, '1.1.1.1')).status).toBe(200);
    expect((await ask('/health', KEY_A, {}, '1.1.1.1')).status).toBe(429);
    expect((await ask('/health', KEY_B, {}, '2.2.2.2')).status).toBe(200);
  });
});

describe('rate limiting', () => {
  it('refills at the configured rate', () => {
    let now = 0;
    const limiter = new RateLimiter(2, 1 / 1000, () => now);
    expect([limiter.take('k'), limiter.take('k'), limiter.take('k')]).toEqual([true, true, false]);
    now = 1000;
    expect(limiter.take('k')).toBe(true);
  });
  it('limits per key across different IPs', async () => {
    const { ask } = hub({ RATE_BURST: '2', RATE_PER_MIN: '1' });
    const statuses = [];
    for (const ip of ['1.1.1.1', '2.2.2.2', '3.3.3.3']) statuses.push((await ask('/health', KEY_A, {}, ip)).status);
    expect(statuses).toEqual([200, 200, 429]);
    expect((await ask('/health', KEY_B, {}, '4.4.4.4')).status).toBe(200);
  });
});

describe('proxy allowlist and SSRF', () => {
  const rejected = ['http://gamefaqs.gamespot.com/', 'https://evil.example/', 'https://gamefaqs.gamespot.com@evil.example/', 'https://gamefaqs.gamespot.com:8443/', 'https://user:pw@gamefaqs.gamespot.com/', 'https://169.254.169.254/latest/meta-data/', 'https://127.0.0.1/', 'file:///etc/passwd'];
  it.each(rejected)('rejects %s', async (target) => {
    const { ask, calls } = hub();
    expect((await ask(`/proxy?url=${encodeURIComponent(target)}`, KEY_A)).status).toBe(403);
    expect(calls).toEqual([]);
  });
  it('compresses text for a client that accepts it', async () => {
    const page = { get: async () => ({ status: 200, text: '<p>walkthrough</p>'.repeat(200), url: 'https://gamefaqs.gamespot.com/x' }) } as unknown as FakeBrowser;
    const { ask } = hub({}, page);
    const response = await ask(`/proxy?url=${encodeURIComponent('https://gamefaqs.gamespot.com/x')}`, KEY_A, { headers: { 'accept-encoding': 'gzip' } });
    expect(response.headers.get('content-encoding')).toBe('gzip');
  });

  it('fetches an allowlisted guide through the browser', async () => {
    const { ask, calls } = hub();
    const response = await ask(`/proxy?url=${encodeURIComponent('https://gamefaqs.gamespot.com/x')}`, KEY_A);
    expect([response.status, await response.text()]).toEqual([200, '<html>guide</html>']);
    expect(calls).toEqual(['https://gamefaqs.gamespot.com/x']);
  });
  it('retries once when Chromium died under the request', async () => {
    let tries = 0;
    const { ask, lines } = hub({}, {
      get: async (url: string) => { if (++tries === 1) throw new Error('browserContext.newPage: Target page, context or browser has been closed'); return { status: 200, text: 'ok', url }; },
      getBytes: async () => { throw new Error('not used'); },
    });
    const response = await ask(`/proxy?url=${encodeURIComponent('https://gamefaqs.gamespot.com/x')}`, KEY_A);
    expect([response.status, await response.text(), tries]).toEqual([200, 'ok', 2]);
    expect(lines.some((l) => l.includes('"event":"browser.retry"'))).toBe(true);
  });
  it('serves Zelda Dungeon pages and its same-host screenshots through the browser (images are plain http:// in the site HTML, so the client upgrades them)', async () => {
    const { ask, calls } = hub();
    for (const url of ['https://www.zeldadungeon.net/a-link-to-the-past-walkthrough/', 'https://www.zeldadungeon.net/Zelda03/Walkthrough/02/001.png']) {
      expect((await ask(`/proxy?url=${encodeURIComponent(url)}${url.endsWith('.png') ? '&bytes=1' : ''}`, KEY_A)).status).toBe(200);
    }
    expect(calls).toEqual(['https://www.zeldadungeon.net/a-link-to-the-past-walkthrough/']);
    expect((await ask(`/proxy?url=${encodeURIComponent('http://www.zeldadungeon.net/GuidePics/Damage_4.gif')}&bytes=1`, KEY_A)).status).toBe(403);
  });
  it('blocks private, loopback, link-local and mapped addresses', () => {
    for (const [address, family] of [['10.1.2.3', 4], ['127.0.0.1', 4], ['169.254.169.254', 4], ['192.168.1.1', 4], ['172.16.0.9', 4], ['100.64.0.1', 4], ['::1', 6], ['fd00::1', 6], ['fe80::1', 6], ['::ffff:10.0.0.1', 6]] as const) expect(isBlockedAddress(address, family), address).toBe(true);
    for (const [address, family] of [['93.184.216.34', 4], ['2606:4700::1111', 6]] as const) expect(isBlockedAddress(address, family), address).toBe(false);
  });
  it('refuses an allowlisted name that resolves to a loopback address (DNS trick)', async () => {
    const config = loadConfig({ API_KEYS: KEY_A, PROXY_ALLOW_HOSTS: 'localhost' });
    await expect(safeGet(new URL('https://localhost/'), config)).rejects.toThrow(/non-public address/);
  });
  it('re-checks a redirect target against the allowlist', () => {
    const redirectTarget = new URL('//evil.example/x', 'https://gamefaqs.gamespot.com/a');
    expect(() => assertAllowed(redirectTarget, ['gamefaqs.gamespot.com'])).toThrow(HttpError);
  });
});

describe('ai and media', () => {
  it('only relays to configured AI base URLs', async () => {
    const { ask } = hub();
    const post = (baseUrl: string) => ask('/ai/chat', KEY_A, { method: 'POST', body: JSON.stringify({ baseUrl, messages: [] }) });
    expect((await post('http://169.254.169.254/v1')).status).toBe(403);
    expect((await post('http://ollama.lan:11434/v1.evil/')).status).toBe(403);
    const none = hub({ AI_ALLOW_BASE_URLS: '' });
    expect((await none.ask('/ai/chat', KEY_A, { method: 'POST', body: JSON.stringify({ baseUrl: 'http://localhost:11434/v1' }) })).status).toBe(403);
  });
  it('only resolves media from configured hosts', async () => {
    const { ask } = hub();
    expect((await ask('/media/resolve', KEY_A, { method: 'POST', body: JSON.stringify({ url: 'https://evil.example/v' }) })).status).toBe(403);
    expect((await ask('/media/resolve', KEY_A, { method: 'POST', body: JSON.stringify({ url: 'http://www.youtube.com/watch?v=1' }) })).status).toBe(403);
  });
  it('answers 400 to a body that is not JSON', async () => {
    const { ask, lines } = hub();
    const res = await ask('/media/resolve', KEY_A, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    expect(res.status, lines.join()).toBe(400);
  });
  it('rejects oversized bodies', async () => {
    const { ask } = hub({ MAX_BODY_BYTES: '100' });
    const response = await ask('/ai/chat', KEY_A, { method: 'POST', body: 'x'.repeat(500), headers: { 'content-length': '500' } });
    expect(response.status).toBe(413);
  });
});

describe('response cache', () => {
  const PAGE = `/proxy?url=${encodeURIComponent('https://gamefaqs.gamespot.com/x')}`;
  const IMAGE = `/proxy?url=${encodeURIComponent('https://faqs.neoseeker.com/a.png')}&bytes=1`;
  const BROWSER_IMAGE = `/proxy?url=${encodeURIComponent('https://www.zeldadungeon.net/a.png')}&bytes=1`;

  function cachingHub(env: Record<string, string> = {}) {
    const upstream = { page: 0, browserImage: 0, plain: 0, plainAnswer: { status: 200, type: 'image/png', body: Buffer.from([3]), url: 'https://final/' }, imageAnswer: { status: 200, type: 'image/png', bytes: Buffer.from([1, 2]) } };
    const config = loadConfig({ API_KEYS: KEY_A, TRUSTED_PROXY: '1', DATA_DIR: mkdtempSync(join(tmpdir(), 'hub-')), ...env });
    const lines: string[] = [];
    const browser = {
      get: async (url: string) => { upstream.page++; await new Promise((r) => setTimeout(r, 5)); return { status: 200, text: '<html>guide</html>', url: `${url}#final` }; },
      getBytes: async () => { upstream.browserImage++; return upstream.imageAnswer; },
    };
    const plain = async () => { upstream.plain++; return upstream.plainAnswer; };
    const app = createApp(config, { browser, plain }, (line) => lines.push(line));
    const ask = (path: string) => app.request(`/api/v1${path}`, { headers: { authorization: `Bearer ${KEY_A}`, 'x-forwarded-proto': 'https', 'x-forwarded-for': '9.9.9.9' } });
    const events = (event: string) => lines.map((line) => JSON.parse(line)).filter((line) => line.event === event);
    return { app, ask, upstream, events, lines };
  }
  const snapshot = async (response: Response) => [response.status, response.headers.get('content-type'), response.headers.get('x-final-url'), Buffer.from(await response.arrayBuffer()).toString('hex')];

  it('serves a repeat request from disk, identical to the first, without going upstream', async () => {
    const { ask, upstream, events } = cachingHub();
    for (const path of [PAGE, IMAGE, BROWSER_IMAGE]) {
      const first = await snapshot(await ask(path));
      expect(await snapshot(await ask(path))).toEqual(first);
    }
    expect(upstream).toMatchObject({ page: 1, plain: 1, browserImage: 1 });
    expect(events('request').map((line) => line.cache)).toEqual(['miss', 'hit', 'miss', 'hit', 'miss', 'hit']);
  });
  it('does not cache errors or an HTML (challenge) answer to an image request', async () => {
    const { ask, upstream, events } = cachingHub();
    upstream.plainAnswer = { status: 200, type: 'text/html', body: Buffer.from('<html>Just a moment</html>'), url: 'u' };
    upstream.imageAnswer = { status: 403, type: 'text/html', bytes: Buffer.from('no') };
    for (const path of [IMAGE, IMAGE, BROWSER_IMAGE, BROWSER_IMAGE]) await ask(path);
    expect(upstream).toMatchObject({ plain: 2, browserImage: 2 });
    expect(events('cache.write')).toEqual([]);
    expect(events('request').map((line) => line.cache)).toEqual(['bypass', 'bypass', 'bypass', 'bypass']);
  });
  it('refetches and overwrites an expired entry', async () => {
    const { ask, upstream, events } = cachingHub({ CACHE_PAGE_TTL_HOURS: '0' });
    await ask(PAGE);
    await ask(PAGE);
    expect(upstream.page).toBe(2);
    expect(events('request').map((line) => line.cache)).toEqual(['miss', 'stale']);
  });
  it('skips and replaces a fresh cached entry when asked for fresh=1 (re-download)', async () => {
    const { ask, upstream, events } = cachingHub();
    await ask(PAGE);
    await ask(`${PAGE}&fresh=1`);
    await ask(PAGE);
    expect(upstream.page).toBe(2);
    expect(events('request').map((line) => line.cache)).toEqual(['miss', 'refresh', 'hit']);
  });
  it('makes one upstream fetch for concurrent identical requests', async () => {
    const { ask, upstream } = cachingHub();
    const answers = await Promise.all([ask(PAGE), ask(PAGE), ask(PAGE)]);
    expect(upstream.page).toBe(1);
    expect(await Promise.all(answers.map(snapshot))).toSatisfy((all: unknown[]) => new Set(all.map((one) => JSON.stringify(one))).size === 1);
  });
  it('reports stats and purges everything', async () => {
    const { app, ask } = cachingHub();
    expect(await (await ask('/cache')).json()).toEqual({ entries: 0, bytes: 0 });
    await ask(PAGE);
    await ask(IMAGE);
    expect(await (await ask('/cache')).json()).toEqual({ entries: 2, bytes: '<html>guide</html>'.length + 1 });
    const purge = (key?: string) => app.request('/api/v1/cache', { method: 'DELETE', headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': '9.9.9.9', ...(key ? { authorization: `Bearer ${key}` } : {}) } });
    expect((await purge()).status).toBe(401);
    expect(await (await purge(KEY_A)).json()).toEqual({ entries: 0, bytes: 0 });
    await ask(PAGE);
    expect(await (await ask('/cache')).json()).toMatchObject({ entries: 1 });
  });
  it('logs fetch and write events without bodies or full keys', async () => {
    const { ask, events, lines } = cachingHub();
    await ask(PAGE);
    expect(events('fetch.upstream')).toMatchObject([{ host: 'gamefaqs.gamespot.com', via: 'chromium', status: 200, bytes: 18 }]);
    expect(events('cache.write')).toMatchObject([{ host: 'gamefaqs.gamespot.com', bytes: 18, kind: 'page' }]);
    expect(lines.join('\n')).not.toMatch(/guide<|[0-9a-f]{64}/);
  });
});

describe('cors', () => {
  it('answers preflight without a key for listed origins only', async () => {
    const { app } = hub();
    const preflight = (origin: string) => app.request('/api/v1/proxy', { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET', 'access-control-request-headers': 'authorization', 'x-forwarded-for': '5.5.5.5' } });
    expect((await preflight('http://localhost')).headers.get('access-control-allow-origin')).toBe('http://localhost');
    expect((await preflight('https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
  });

  it('allows the headers an archive upload sends', async () => {
    const { app } = hub();
    const res = await app.request('/api/v1/archives', { method: 'OPTIONS', headers: { origin: 'http://localhost', 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization,x-archive-ref,x-archive-parser', 'x-forwarded-for': '5.5.5.5' } });
    expect(res.headers.get('access-control-allow-headers')?.toLowerCase().split(',')).toEqual(expect.arrayContaining(['authorization', 'x-archive-ref', 'x-archive-parser']));
  });
});

describe('archives', () => {
  const ref = { provider: 'gamefaqs', id: '55027', gameId: 'snes/563538', gameTitle: 'Chrono Trigger', title: 'Guide', format: 'txt', url: 'https://gamefaqs.gamespot.com/x' };
  const gz = Buffer.concat([Buffer.from([0x1f, 0x8b]), Buffer.from('0123456789')]);
  const put = (ask: ReturnType<typeof hub>['ask'], body: Buffer = gz) => ask('/archives', KEY_B, { method: 'PUT', body: new Uint8Array(body), headers: { 'x-archive-ref': encodeURIComponent(JSON.stringify(ref)) } });

  it('stores an upload, lists it and serves it back in chunks', async () => {
    const { ask } = hub();
    expect((await ask('/archives/info?key=gamefaqs:55027', KEY_B)).status).toBe(404);
    expect((await put(ask)).status).toBe(201);
    const info = await (await ask('/archives/info?key=gamefaqs:55027', KEY_B)).json();
    expect(info).toMatchObject({ key: 'gamefaqs:55027', bytes: gz.length, ref: { gameTitle: 'Chrono Trigger' } });
    expect(await (await ask('/archives', KEY_A)).json()).toHaveLength(1);
    const first = Buffer.from(await (await ask('/archives/chunk?key=gamefaqs:55027&start=0&end=5', KEY_B)).arrayBuffer());
    const rest = Buffer.from(await (await ask(`/archives/chunk?key=gamefaqs:55027&start=5&end=${gz.length}`, KEY_B)).arrayBuffer());
    expect(Buffer.concat([first, rest])).toEqual(gz);
  });

  it('refuses a body that is not gzip, a missing ref, a bad range and oversize uploads', async () => {
    const { ask } = hub({ MAX_ARCHIVE_BYTES: '100' });
    expect((await put(ask, Buffer.from('plain text'))).status).toBe(400);
    expect((await ask('/archives', KEY_B, { method: 'PUT', body: new Uint8Array(gz) })).status).toBe(400);
    expect((await put(ask)).status).toBe(201);
    expect((await ask('/archives/chunk?key=gamefaqs:55027&start=5&end=999', KEY_B)).status).toBe(400);
    expect((await put(ask, Buffer.concat([gz, Buffer.alloc(200)]))).status).toBe(413);
  });

  it('rebuilds archives from an older parser at startup, and leaves current ones', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hub-'));
    const seeded = createArchives(join(dir, 'archives'));
    await seeded.put(ref as GuideRef, gz, 'old-stamp');
    await seeded.put({ ...ref, id: '1' } as GuideRef, gz, PARSER_STAMPS.gamefaqs);
    const { ask } = hub({ DATA_DIR: dir });
    await expect.poll(async () => (await (await ask('/jobs', KEY_A)).json()).map((job: { ref: { id: string } }) => job.ref.id)).toEqual(['55027']);
  });

  it('drops the Pokédex archive an older hub built, without trying to rebuild it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hub-'));
    await createArchives(join(dir, 'archives')).put({ ...ref, provider: 'pokedex', id: 'national' } as unknown as GuideRef, gz, 'old-stamp');
    const { ask } = hub({ DATA_DIR: dir });
    await expect.poll(async () => (await ask('/archives', KEY_A)).json()).toEqual([]);
    expect(await (await ask('/jobs', KEY_A)).json()).toEqual([]);
  });

  it('needs a key', async () => {
    expect((await hub().ask('/archives', undefined)).status).toBe(401);
  });
});

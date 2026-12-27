import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const ADMIN = 'A'.repeat(43);
const PAGE = `/proxy?url=${encodeURIComponent('https://gamefaqs.gamespot.com/x')}`;

function hub(env: Record<string, string> = {}, dataDir = mkdtempSync(join(tmpdir(), 'hub-'))) {
  const config = loadConfig({ API_KEYS: ADMIN, DATA_DIR: dataDir, TRUSTED_PROXY: '1', ...env });
  const lines: string[] = [];
  const upstream = { page: 0 };
  const browser = { get: async (url: string) => { upstream.page++; return { status: 200, text: '<html>guide</html>', url }; }, getBytes: async () => ({ status: 200, type: 'image/png', bytes: Buffer.from([1]) }) };
  const app = createApp(config, { browser, plain: async () => ({ status: 200, type: 'image/png', body: Buffer.from([3]), url: 'u' }) }, (line) => lines.push(line));
  const ask = (path: string, key?: string, init: RequestInit = {}, ip = '9.9.9.9') =>
    app.request(`/api/v1${path}`, { ...init, headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': ip, ...(key ? { authorization: `Bearer ${key}` } : {}), ...init.headers } });
  const json = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });
  const events = (event: string) => lines.map((line) => JSON.parse(line)).filter((line) => line.event === event);
  const issueCode = async () => ((await (await ask('/pair/code', ADMIN, { method: 'POST' })).json()) as { code: string }).code;
  const pair = async (name = 'Duo') => (await (await ask('/pair', undefined, json({ code: await issueCode(), name }))).json()) as { key: string; deviceId: string };
  return { ask, json, events, issueCode, pair, lines, dataDir, upstream };
}

describe('pairing', () => {
  it('trades a code for a device key that works on device endpoints and shows up in the device list', async () => {
    const { ask, pair, events } = hub();
    const { key, deviceId } = await pair('Retroid Duo');
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect((await ask('/health', key)).status).toBe(200);
    expect((await ask(PAGE, key)).status).toBe(200);
    const listed = (await (await ask('/devices', ADMIN)).json()) as Array<Record<string, unknown>>;
    expect(listed).toMatchObject([{ id: deviceId, name: 'Retroid Duo' }]);
    expect(JSON.stringify(listed)).not.toMatch(/keyHash|[0-9a-f]{64}/);
    expect(events('device.pair')).toMatchObject([{ deviceId, name: 'Retroid Duo' }]);
  });

  it('issues 8-character codes from an unambiguous alphabet', async () => {
    const { issueCode } = hub();
    expect(await issueCode()).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
  });

  it('accepts a code once, and refuses an expired one', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { ask, json, issueCode } = hub();
      const used = await issueCode();
      expect((await ask('/pair', undefined, json({ code: used.toLowerCase(), name: 'a' }))).status).toBe(200);
      expect((await ask('/pair', undefined, json({ code: used, name: 'b' }))).status).toBe(401);
      const stale = await issueCode();
      vi.setSystemTime(Date.now() + 10 * 60_000 + 1);
      expect((await ask('/pair', undefined, json({ code: stale, name: 'c' }))).status).toBe(401);
    } finally { vi.useRealTimers(); }
  });

  it('counts wrong codes as failed auths for the IP', async () => {
    const { ask, json } = hub({ AUTH_FAILURES_PER_10_MIN: '3' });
    for (let i = 0; i < 3; i++) expect((await ask('/pair', undefined, json({ code: 'WRONGCODE', name: 'x' }), '6.6.6.6')).status).toBe(401);
    expect((await ask('/pair', undefined, json({ code: 'WRONGCODE', name: 'x' }), '6.6.6.6')).status).toBe(429);
    expect((await ask('/health', ADMIN, {}, '6.6.6.6')).status).toBe(429);
  });

  it('rejects a missing name without spending the code', async () => {
    const { ask, json, issueCode } = hub();
    const code = await issueCode();
    expect((await ask('/pair', undefined, json({ code, name: '  ' }))).status).toBe(400);
    expect((await ask('/pair', undefined, json({ code, name: 'ok' }))).status).toBe(200);
  });
});

describe('device keys', () => {
  it('stop working the moment the device is revoked', async () => {
    const { ask, pair, events } = hub();
    const { key, deviceId } = await pair();
    expect((await ask('/health', key)).status).toBe(200);
    expect((await ask(`/devices/${deviceId}`, ADMIN, { method: 'DELETE' })).status).toBe(204);
    expect((await ask('/health', key)).status).toBe(401);
    expect((await ask(`/devices/${deviceId}`, ADMIN, { method: 'DELETE' })).status).toBe(404);
    expect(await (await ask('/devices', ADMIN)).json()).toEqual([]);
    expect(events('device.revoke')).toMatchObject([{ deviceId, name: 'Duo' }]);
  });

  it('are refused on admin endpoints', async () => {
    const { ask, pair } = hub();
    const { key } = await pair();
    for (const [path, init] of [['/pair/code', { method: 'POST' }], ['/devices', {}], ['/devices/x', { method: 'DELETE' }], ['/cache', {}], ['/cache', { method: 'DELETE' }], ['/settings', {}], ['/settings', { method: 'PUT', body: '{}' }]] as const) {
      expect((await ask(path, key, init)).status, path).toBe(403);
    }
  });

  it('survive an app restart on the same data dir', async () => {
    const first = hub();
    const { key, deviceId } = await first.pair();
    const second = hub({}, first.dataDir);
    expect((await second.ask('/health', key)).status).toBe(200);
    expect(await (await second.ask('/devices', ADMIN)).json()).toMatchObject([{ id: deviceId }]);
  });

  it('log the device name, device.seen once per process, and never a key or code', async () => {
    const { ask, events, issueCode, lines } = hub();
    const code = await issueCode();
    const { key } = (await (await ask('/pair', undefined, { method: 'POST', body: JSON.stringify({ code, name: 'Thor' }), headers: { 'content-type': 'application/json' } })).json()) as { key: string };
    await ask('/health', key);
    await ask('/health', key);
    await ask('/health', ADMIN);
    expect(events('device.seen')).toMatchObject([{ name: 'Thor' }]);
    const requests = events('request').filter((line) => line.path === '/api/v1/health');
    expect(requests[0]).toMatchObject({ device: 'Thor' });
    expect(requests[0].key).toBeUndefined();
    expect(requests[2]).toMatchObject({ key: expect.stringMatching(/^[0-9a-f]{8}$/) });
    expect(requests[2].device).toBeUndefined();
    expect(lines.join('\n')).not.toMatch(new RegExp(`${key}|${code}|authorization`, 'i'));
  });

  it('write lastSeenAt to disk at most once a minute but report it live', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const { ask, pair, dataDir } = hub();
      const { key, deviceId } = await pair();
      const onDisk = async () => JSON.parse(await (await import('node:fs/promises')).readFile(join(dataDir, 'devices.json'), 'utf8'))[0].lastSeenAt as number;
      const paired = await onDisk();
      vi.setSystemTime(Date.now() + 5_000);
      await ask('/health', key);
      expect(await onDisk()).toBe(paired + 5_000);
      vi.setSystemTime(Date.now() + 5_000);
      await ask('/health', key);
      expect(await onDisk()).toBe(paired + 5_000);
      expect(await (await ask('/devices', ADMIN)).json()).toMatchObject([{ id: deviceId, lastSeenAt: paired + 10_000 }]);
      vi.setSystemTime(Date.now() + 60_000);
      await ask('/health', key);
      expect(await onDisk()).toBe(paired + 70_000);
    } finally { vi.useRealTimers(); }
  });
});

describe('runtime settings', () => {
  const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body), headers: { 'content-type': 'application/json' } });

  it('reports the effective values, with env over defaults', async () => {
    const { ask } = hub({ CACHE_PAGE_TTL_HOURS: '12' });
    expect(await (await ask('/settings', ADMIN)).json()).toEqual({ cachePageTtlHours: 12, cacheImageTtlHours: 2160, browserImageConcurrency: 4, browserIdleMs: 120_000, ratePerMin: 3000, rateBurst: 1000 });
  });

  it('takes effect without a restart: a TTL change flips a hit to stale', async () => {
    const { ask, upstream, events } = hub();
    await ask(PAGE, ADMIN);
    await ask(PAGE, ADMIN);
    expect(upstream.page).toBe(1);
    expect((await ask('/settings', ADMIN, put({ cachePageTtlHours: 0 }))).status).toBe(200);
    await ask(PAGE, ADMIN);
    expect(upstream.page).toBe(2);
    expect(events('request').filter((line) => line.cache).map((line) => line.cache)).toEqual(['miss', 'hit', 'stale']);
    expect(events('settings.change')).toMatchObject([{ fields: { cachePageTtlHours: 0 } }]);
  });

  it('takes effect on the rate limiter', async () => {
    const { ask } = hub();
    await ask('/settings', ADMIN, put({ rateBurst: 1 }));
    expect((await ask('/health', ADMIN, {}, '3.3.3.3')).status).toBe(200);
    expect((await ask('/health', ADMIN, {}, '3.3.3.3')).status).toBe(429);
  });

  it('rejects bad input with 400 and changes nothing', async () => {
    const { ask } = hub();
    for (const body of [{ cachePageTtlHours: -1 }, { browserImageConcurrency: 0 }, { rateBurst: 1.5 }, { ratePerMin: '5' }, { nope: 1 }, { cachePageTtlHours: 5, browserIdleMs: 1 }, [], 'x']) {
      expect((await ask('/settings', ADMIN, put(body))).status, JSON.stringify(body)).toBe(400);
    }
    expect(await (await ask('/settings', ADMIN)).json()).toMatchObject({ cachePageTtlHours: 168 });
  });

  it('overrides env and survives a restart', async () => {
    const first = hub({ CACHE_PAGE_TTL_HOURS: '12' });
    await first.ask('/settings', ADMIN, put({ cachePageTtlHours: 24, browserIdleMs: 5000 }));
    const second = hub({ CACHE_PAGE_TTL_HOURS: '12' }, first.dataDir);
    expect(await (await second.ask('/settings', ADMIN)).json()).toMatchObject({ cachePageTtlHours: 24, browserIdleMs: 5000, rateBurst: 1000 });
  });
});

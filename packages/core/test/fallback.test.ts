import { describe, expect, it } from 'vitest';
import { FallbackHttpClient, HubFirstHttpClient } from '../src/http';
import type { BytesResponse, HttpResponse } from '../src/types';

const ok = (text: string) => ({ get: async (): Promise<HttpResponse> => ({ status: 200, text, url: 'u' }), getBytes: async (): Promise<BytesResponse> => ({ status: 200, type: 'image/png', bytes: new Uint8Array([1]) }) });
const blocked = { ...ok(''), get: async (): Promise<HttpResponse> => ({ status: 403, text: 'Just a moment', url: 'u' }) };
const broken = { ...ok(''), get: async (): Promise<HttpResponse> => { throw new Error('webview died'); } };
const notFound = { ...ok(''), get: async (): Promise<HttpResponse> => ({ status: 404, text: '', url: 'u' }) };

describe('FallbackHttpClient', () => {
  it('uses the primary when it answers, and logs the path', async () => {
    const log: string[] = [];
    const client = new FallbackHttpClient(ok('device'), ok('server'), (line) => log.push(line));
    expect((await client.get('https://a.test/x')).text).toBe('device');
    expect(log[0]).toMatch(/^device a\.test 200/);
  });
  it('falls back on a challenge or a thrown error', async () => {
    expect((await new FallbackHttpClient(blocked, ok('server')).get('https://a.test/')).text).toBe('server');
    expect((await new FallbackHttpClient(broken, ok('server')).get('https://a.test/')).text).toBe('server');
  });
  it('keeps a real 404 instead of asking the server', async () => {
    expect((await new FallbackHttpClient(notFound, ok('server')).get('https://a.test/')).status).toBe(404);
  });
  it('fails clearly with no server set', async () => {
    await expect(new FallbackHttpClient(blocked).get('https://a.test/')).rejects.toThrow(/no server is set/);
  });
  it('falls back for bytes too', async () => {
    const failing = { ...ok(''), getBytes: async (): Promise<BytesResponse> => ({ status: 403, type: 'text/html', bytes: new Uint8Array() }) };
    expect((await new FallbackHttpClient(failing, ok('')).getBytes('https://a.test/i.png')).type).toBe('image/png');
  });
});

describe('HubFirstHttpClient', () => {
  it('uses the hub, moves to the device while the hub is unreachable, and tries the hub again later', async () => {
    let now = 0;
    let hubUp = false;
    const hub = { ...ok('hub'), get: async (): Promise<HttpResponse> => { if (!hubUp) throw new TypeError('Failed to fetch'); return { status: 200, text: 'hub', url: 'u' }; } };
    const client = new HubFirstHttpClient(hub, ok('device'), undefined, 60_000, () => now);
    expect((await client.get('https://a.test/')).text).toBe('device');
    hubUp = true;
    expect((await client.get('https://a.test/')).text).toBe('device');
    now = 60_000;
    expect((await client.get('https://a.test/')).text).toBe('hub');
    client.hubDown();
    expect((await client.get('https://a.test/')).text).toBe('device');
  });
  it('keeps a failed hub answer, except a 403, which the device retries without marking the hub down', async () => {
    expect((await new HubFirstHttpClient(notFound, ok('device')).get('https://a.test/')).status).toBe(404);
    const client = new HubFirstHttpClient({ ...ok('hub'), get: blocked.get }, ok('device'));
    expect((await client.get('https://a.test/')).text).toBe('device');
    expect((await client.getBytes('https://a.test/')).bytes).toEqual(new Uint8Array([1]));
  });
  it('skips the hub for a site it was challenged on, until the wait is over', async () => {
    let now = 0;
    const asked: string[] = [];
    const hub = { ...ok('hub'), get: async (url: string): Promise<HttpResponse> => { asked.push(url); return { status: url.includes('a.test') ? 403 : 200, text: 'hub', url }; } };
    const client = new HubFirstHttpClient(hub, ok('device'), undefined, 60_000, () => now, 600_000);
    for (const url of ['https://a.test/1', 'https://a.test/2', 'https://b.test/1']) await client.get(url);
    now = 600_000;
    await client.get('https://a.test/3');
    expect(asked).toEqual(['https://a.test/1', 'https://b.test/1', 'https://a.test/3']);
  });
  it('fails over to the device when the hub is too slow to answer', async () => {
    const stuck = { ...ok('hub'), get: () => new Promise<HttpResponse>(() => {}) };
    const log: string[] = [];
    const client = new HubFirstHttpClient(stuck, ok('device'), (line) => log.push(line), 60_000, Date.now, 600_000, 5);
    expect((await client.get('https://a.test/')).text).toBe('device');
    expect(log[0]).toMatch(/silent for .* on a\.test/);
  });
});

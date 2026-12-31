import { afterEach, describe, expect, it, vi } from 'vitest';
import { ContentService, type GuideProvider, type GuideRef, ProxyHttpClient, reconnectHub } from '../src';

afterEach(() => { reconnectHub(); vi.unstubAllGlobals(); });

describe('ProxyHttpClient', () => {
  it('sends the hub key as a Bearer header on pages and images, and none without a key', async () => {
    const seen: Array<Record<string, string> | undefined> = [];
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => { seen.push(init?.headers as Record<string, string>); return new Response('x'); });
    const hub = new ProxyHttpClient('https://hub.test', 'k'.repeat(43));
    await hub.get('https://a.test/', { headers: { 'x-extra': '1' } });
    await hub.getBytes('https://a.test/i.png');
    expect(seen[0]).toEqual({ 'x-extra': '1', authorization: `Bearer ${'k'.repeat(43)}` });
    expect(seen[1]?.authorization).toBe(`Bearer ${'k'.repeat(43)}`);
    await new ProxyHttpClient('http://localhost:8787').getBytes('https://a.test/i.png');
    expect(seen[2]).toEqual({});
  });

  it('says the hub cannot be reached instead of the browser\'s fetch error', async () => {
    vi.stubGlobal('fetch', async () => { throw new TypeError('Failed to fetch'); });
    await expect(new ProxyHttpClient('https://hub.test').get('https://a.test/')).rejects.toThrow("Can't reach the hub (no connection).");
  });

  it('asks the hub for fresh copies only while re-downloading, and stops even when the re-download fails', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (url: string) => { urls.push(url); return new Response('x'); });
    const hub = new ProxyHttpClient('https://hub.test');
    let fail = false;
    const provider = { id: 'gamefaqs', async fetchGuide() { await hub.get('https://a.test/'); if (fail) throw new Error('blocked'); return { kind: 'txt', text: 'x' }; } } as unknown as GuideProvider;
    const ref = { provider: 'gamefaqs', id: '1', gameId: 'g', title: 't', format: 'txt', url: 'https://a.test/' } as GuideRef;
    const svc = new ContentService([provider], undefined, { http: hub });
    await svc.getGuide(ref);
    await svc.getGuide(ref, { refresh: true });
    fail = true;
    await expect(svc.getGuide(ref, { refresh: true })).rejects.toThrow('blocked');
    await hub.get('https://a.test/');
    expect(urls.map((url) => url.includes('fresh=1'))).toEqual([false, true, true, false]);
  });
});

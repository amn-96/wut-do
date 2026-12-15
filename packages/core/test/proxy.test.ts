import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProxyHttpClient } from '../src/http';

afterEach(() => vi.unstubAllGlobals());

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
});

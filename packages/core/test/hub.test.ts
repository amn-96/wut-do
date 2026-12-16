import { afterEach, describe, expect, it, vi } from 'vitest';
import { pairWithHub } from '../src/hub';

afterEach(() => vi.unstubAllGlobals());

describe('pairWithHub', () => {
  it('posts the trimmed code and name and returns the issued key', async () => {
    const calls: Array<[string, RequestInit]> = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => { calls.push([url, init]); return Response.json({ key: 'k'.repeat(43), deviceId: 'ab12cd34' }); });
    expect(await pairWithHub('https://hub.test', ' ABCD2345 ', ' Duo ')).toEqual({ key: 'k'.repeat(43), deviceId: 'ab12cd34' });
    expect(calls[0]![0]).toBe('https://hub.test/api/v1/pair');
    expect(JSON.parse(calls[0]![1].body as string)).toEqual({ code: 'ABCD2345', name: 'Duo' });
    expect(calls[0]![1].headers).not.toHaveProperty('authorization');
  });

  it('explains a wrong code, a throttled network and an unreachable hub', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 401 }));
    await expect(pairWithHub('https://hub.test', 'x', 'y')).rejects.toThrow('wrong or expired');
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 429 }));
    await expect(pairWithHub('https://hub.test', 'x', 'y')).rejects.toThrow('Too many');
    vi.stubGlobal('fetch', async () => { throw new TypeError('network'); });
    await expect(pairWithHub('https://hub.test', 'x', 'y')).rejects.toThrow("Can't reach");
  });
});

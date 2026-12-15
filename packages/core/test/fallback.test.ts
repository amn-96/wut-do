import { describe, expect, it } from 'vitest';
import { FallbackHttpClient } from '../src/http';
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

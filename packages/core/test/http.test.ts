import { afterEach, describe, expect, it, vi } from 'vitest';
import { FetchHttpClient } from '../src/http';

describe('FetchHttpClient', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches an address relative to the page, as the hub web app does for RomM covers', async () => {
    vi.stubGlobal('fetch', async (url: string) => new Response(url, { headers: { 'content-type': 'image/png' } }));
    const res = await new FetchHttpClient().getBytes('/api/v1/romm/assets/cover.png');
    expect(new TextDecoder().decode(res.bytes)).toBe('/api/v1/romm/assets/cover.png');
  });
});

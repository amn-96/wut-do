import { describe, expect, it } from 'vitest';
import { type ByteHttpClient, type CachedImage, cachedImage } from '../src';

const images = () => {
  const kept = new Map<string, CachedImage>();
  return { get: async (key: string) => kept.get(key), all: async () => [...kept.values()], put: async (image: CachedImage) => { kept.set(image.key, image); }, remove: async (key: string) => { kept.delete(key); } };
};

describe('cachedImage', () => {
  it('fetches once per key and keeps the shrunk copy, again when the URL changes, and never saves a non-image', async () => {
    const fetched: string[] = [];
    const http = { getBytes: async (url: string) => { fetched.push(url); return { status: 200, type: url.endsWith('.html') ? 'text/html' : 'image/svg+xml; charset=utf-8', bytes: new Uint8Array([1]) }; } } as unknown as ByteHttpClient;
    const store = images();
    const shrink = async () => ({ type: 'image/webp', bytes: new Uint8Array([2]) });
    const logo = await shrink();
    expect(await cachedImage(store, http, 'platform:1', 'https://r/a.svg', shrink)).toEqual(logo);
    expect(await cachedImage(store, http, 'platform:1', 'https://r/a.svg', shrink)).toEqual(logo);
    await cachedImage(store, http, 'platform:1', 'https://r/b.svg', shrink);
    expect(await cachedImage(store, http, 'platform:2', 'https://r/login.html', shrink)).toBeUndefined();
    expect(fetched).toEqual(['https://r/a.svg', 'https://r/b.svg', 'https://r/login.html']);
    expect(await store.all()).toHaveLength(1);
  });
});

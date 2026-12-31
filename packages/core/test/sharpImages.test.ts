import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSET_LIMITS, ZeldaDungeonProvider, fetchGuideWithImages, imageUrls, parseHtml, type GuideProvider, type GuideRef, type HttpClient } from '../src';
import { sharpen } from '../src/providers/shared';

const img = async (html: string) => (await parseHtml(html)).querySelector('img')!;
const png = (width: number, height: number, padding = 0) => {
  const bytes = new Uint8Array(32 + padding);
  bytes.set([0x89, 0x50, 0x4e, 0x47]);
  new DataView(bytes.buffer).setUint32(16, width);
  new DataView(bytes.buffer).setUint32(20, height);
  return bytes;
};

describe('sharper guide images', () => {
  it('takes the largest srcset copy up to 1024px wide and remembers the shown width', async () => {
    const shot = await img('<img src="a-850.jpg" width="850" srcset="a.jpg 1999w, a-850.jpg 850w, a-1024.jpg 1024w">');
    sharpen(shot);
    expect([shot.getAttribute('src'), shot.getAttribute('data-display-width')]).toEqual(['a-1024.jpg', '850']);
    const sprite = await img('<img src="s-50.png" width="50" srcset="s-75.png 1.5x, s-100.png 2x">');
    sharpen(sprite);
    expect(sprite.getAttribute('src')).toBe('s-100.png');
  });

  it('asks a Zelda wiki page for up to 1024px of each lazy image', async () => {
    const thumb = (name: string, fileWidth: number) =>
      `<a class="mw-file-description" href="/wiki/File:${name}"><noscript><img src="/wiki/images/thumb/a/a8/${name}/400px-${name}" width="400" data-file-width="${fileWidth}"></noscript><span class="lazy-image-placeholder" data-mw-src="/wiki/images/thumb/a/a8/${name}/400px-${name}"></span></a>`;
    const url = 'https://www.zeldadungeon.net/wiki/Walkthrough:X';
    const text = `<div id="mw-content-text">${thumb('big.jpg', 1920)}${thumb('small.jpg', 640)}</div>`;
    const http: HttpClient = { get: async () => ({ status: 200, text, url }) };
    const page = await new ZeldaDungeonProvider(http).fetchPage({ provider: 'zeldadungeon', gameId: 'x', id: 'x', title: 'X', url, format: 'html' }, { title: 'X', url });
    expect(imageUrls({ kind: 'pages', pages: [page] })).toEqual([
      'https://www.zeldadungeon.net/wiki/images/thumb/a/a8/big.jpg/1024px-big.jpg',
      'https://www.zeldadungeon.net/wiki/images/a/a8/small.jpg',
    ]);
  });

  it('shows a larger copy at the site size and keeps the recompressed bytes only when they are smaller', async () => {
    const provider = { id: 'bulbapedia', fetchGuide: async () => ({ kind: 'html', html: '<img src="https://x/big.png" data-display-width="50"><img src="https://x/tiny.png">', baseUrl: 'https://x/' }) } as unknown as GuideProvider;
    const originals: Record<string, Uint8Array> = { 'https://x/big.png': png(100, 80, 500), 'https://x/tiny.png': png(8, 8) };
    const http = { getBytes: async (url: string) => ({ status: 200, type: 'image/png', bytes: originals[url]! }) } as unknown as HttpClient;
    const recompress = async () => ({ type: 'image/webp', bytes: new Uint8Array(100) });
    const { content } = await fetchGuideWithImages(provider, {} as GuideRef, http, { ...DEFAULT_ASSET_LIMITS, recompress: async (image) => (image.bytes.length > 100 ? { type: 'image/png', bytes: png(100, 80) } : recompress()) });
    expect(content.assets!['https://x/big.png']!.bytes.length).toBe(32);
    expect(content.assets!['https://x/tiny.png']!.type).toBe('image/png');
    expect(content.kind === 'html' && content.html).toContain('<img width="50" height="40" src="https://x/big.png"');
  });

  it('leaves an animated PNG as fetched, so it keeps its frames', async () => {
    const sprite = png(80, 80, 500);
    new DataView(sprite.buffer).setUint32(8, 13);
    sprite.set([...'acTL'].map((c) => c.charCodeAt(0)), 37);
    const provider = { id: 'bulbapedia', fetchGuide: async () => ({ kind: 'html', html: '<img src="https://x/s.png">', baseUrl: 'https://x/' }) } as unknown as GuideProvider;
    const http = { getBytes: async () => ({ status: 200, type: 'image/png', bytes: sprite }) } as unknown as HttpClient;
    const { content } = await fetchGuideWithImages(provider, {} as GuideRef, http, { ...DEFAULT_ASSET_LIMITS, recompress: async () => ({ type: 'image/webp', bytes: new Uint8Array(10) }) });
    expect(content.assets!['https://x/s.png']!.bytes).toEqual(sprite);
  });
});

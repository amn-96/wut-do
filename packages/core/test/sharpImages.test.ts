import { describe, expect, it } from 'vitest';
import { DEFAULT_ASSET_LIMITS, fetchGuideWithImages, parseHtml, type GuideProvider, type GuideRef, type HttpClient } from '../src';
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
});

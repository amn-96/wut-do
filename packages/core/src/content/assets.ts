import type { GuideContent, GuideProvider, GuideRef, HttpClient, SavedAsset } from '../types';

/** Absolute http(s) image URLs a guide shows, in order, de-duplicated. Provider HTML already has absolute URLs. */
export function imageUrls(c: GuideContent): string[] {
  const fromHtml = (html: string) => Array.from(html.matchAll(/<img\b[^>]*?\ssrc="([^"]+)"/gi), (m) => decodeAttr(m[1]!));
  const all =
    c.kind === 'image' ? c.images.map((i) => i.url)
    : c.kind === 'html' ? fromHtml(c.html)
    : c.kind === 'pages' ? c.pages.flatMap((p) => fromHtml(p.html))
    : [];
  return [...new Set(all.filter((u) => /^https?:\/\//i.test(u)))];
}

export const decodeAttr = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

export interface AssetLimits {
  /** Skip any single image larger than this. */
  maxImageBytes: number;
  /** Stop saving a guide's images once this much is stored; the rest load remotely. */
  maxGuideBytes: number;
  /** Parallel image requests (the server still serializes Cloudflare hosts). */
  concurrency: number;
  /** Re-encodes a PNG lossily at the same pixel size; the smaller of the two is saved. JPEGs gain too little to lose quality twice. */
  recompress?: (image: SavedAsset) => Promise<SavedAsset>;
}

export const DEFAULT_ASSET_LIMITS: AssetLimits = { maxImageBytes: 8 * 1024 * 1024, maxGuideBytes: 80 * 1024 * 1024, concurrency: 4 };

/**
 * Download a guide's images. Best effort: an image that fails (old guides hotlink plenty of dead hosts), is not an image, or
 * would break a limit is left out, and the reader falls back to the remote URL. `failed` lists the ones that failed or were not
 * images (worth a retry), not the ones skipped for a limit. `usedBytes` counts toward `maxGuideBytes` (images already saved).
 */
export async function fetchAssets(
  http: Required<Pick<HttpClient, 'getBytes'>>,
  urls: string[],
  limits: AssetLimits,
  onProgress?: (done: number, total: number) => void,
  usedBytes = 0,
): Promise<{ assets: Record<string, SavedAsset>; failed: string[] }> {
  const assets: Record<string, SavedAsset> = {};
  const failed: string[] = [];
  let used = usedBytes, done = 0, next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const url = urls[next++]!;
      try {
        const r = await http.getBytes(url);
        const type = r.type.split(';')[0]!.trim().toLowerCase();
        if (r.status >= 400 || !type.startsWith('image/')) failed.push(url);
        else {
          let asset: SavedAsset = { type, bytes: r.bytes };
          if (limits.recompress && type === 'image/png' && !isAnimatedPng(r.bytes)) {
            const encoded = await limits.recompress(asset).catch(() => asset);
            if (encoded.bytes.length < asset.bytes.length) asset = encoded;
          }
          if (asset.bytes.length <= limits.maxImageBytes && used + asset.bytes.length <= limits.maxGuideBytes) {
            assets[url] = asset;
            used += asset.bytes.length;
          }
        }
      } catch { failed.push(url); }
      onProgress?.(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limits.concurrency, urls.length) }, worker));
  return { assets, failed };
}

export type GuideProgress = (done: number, total: number, phase?: 'pages' | 'images', images?: { done: number; total: number }) => void;

/**
 * Fetches a guide and saves its images. A multi-page guide gets each page's images right after that page, before the provider pauses
 * for the next one, so a site sees page, its images, pause, next page. While a page's images load, progress stays on that page with
 * `images` counting them. Other guides get their images afterwards (phase `images`). Without `getBytes` there are no images.
 */
export async function fetchGuideWithImages(
  provider: GuideProvider,
  ref: GuideRef,
  http: HttpClient | undefined,
  limits: AssetLimits,
  onProgress?: GuideProgress,
  signal?: AbortSignal,
): Promise<{ content: GuideContent; failed: string[] }> {
  const assets: Record<string, SavedAsset> = {};
  const failed: string[] = [];
  const seen = new Set<string>();
  let used = 0;
  let page: { done: number; total: number } | undefined;
  const save = async (urls: string[]) => {
    const fresh = urls.filter((url) => !seen.has(url));
    fresh.forEach((url) => seen.add(url));
    if (!fresh.length || !http?.getBytes) return;
    const report = (done: number, total: number) => {
      signal?.throwIfAborted();
      if (page) onProgress?.(page.done, page.total, 'pages', { done, total });
      else onProgress?.(done, total, 'images');
    };
    const got = await fetchAssets({ getBytes: (url) => http.getBytes!(url) }, fresh, limits, report, used);
    Object.assign(assets, got.assets);
    failed.push(...got.failed);
    used += Object.values(got.assets).reduce((n, a) => n + a.bytes.length, 0);
  };
  const content = await provider.fetchGuide(ref, {
    signal,
    onProgress: (done, total) => { page = { done, total }; onProgress?.(done, total, 'pages'); },
    onPage: (p) => save(imageUrls({ kind: 'pages', pages: [p] })),
  });
  page = undefined;
  await save(imageUrls(content));
  if (Object.keys(assets).length) {
    content.assets = assets;
    sizeImages(content);
  }
  return { content, failed };
}

/** An `acTL` chunk ahead of the pixels. Encoders keep only the first frame of these, which stills animated sprites. */
function isAnimatedPng(b: Uint8Array): boolean {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  for (let at = 8; at + 8 <= b.length; at += 12 + v.getUint32(at)) {
    const chunk = String.fromCharCode(...b.subarray(at + 4, at + 8));
    if (chunk === 'acTL' || chunk === 'IDAT') return chunk === 'acTL';
  }
  return false;
}

/** Pixel size from an image header (PNG, GIF, JPEG, WebP); undefined for anything else. */
export function imageSize(b: Uint8Array): { width: number; height: number } | undefined {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tag = (at: number, s: string) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0));
  if (b.length > 24 && tag(1, 'PNG')) return { width: v.getUint32(16), height: v.getUint32(20) };
  if (b.length > 10 && tag(0, 'GIF8')) return { width: v.getUint16(6, true), height: v.getUint16(8, true) };
  if (b.length > 30 && tag(0, 'RIFF') && tag(8, 'WEBP')) {
    if (tag(12, 'VP8X')) return { width: 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16)), height: 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16)) };
    if (tag(12, 'VP8L')) return { width: 1 + (((b[22]! & 0x3f) << 8) | b[21]!), height: 1 + (((b[24]! & 0x0f) << 10) | (b[23]! << 2) | (b[22]! >> 6)) };
    if (tag(12, 'VP8 ')) return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff };
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    for (let i = 2; i + 9 < b.length; ) {
      if (b[i] !== 0xff) { i++; continue; }
      const marker = b[i + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: v.getUint16(i + 7), height: v.getUint16(i + 5) };
      i += marker === 0xff ? 1 : marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9) ? 2 : 2 + v.getUint16(i + 2);
    }
  }
}

/**
 * Stamp `width`/`height` from the saved bytes onto each `<img>` of html guides, replacing whatever the site wrote (often stale), so
 * a reader reserves the right box before the image decodes and nothing shifts while a long guide scrolls. An image `sharpen` swapped
 * for a larger copy keeps its `data-display-width`.
 */
export function sizeImages(c: GuideContent): void {
  const assets = c.assets;
  if (!assets || (c.kind !== 'html' && c.kind !== 'pages')) return;
  const stamp = (html: string) => html.replace(/<img\b[^>]*?\ssrc="([^"]+)"[^>]*>/gi, (tag, src: string) => {
    const size = assets[decodeAttr(src)] && imageSize(assets[decodeAttr(src)]!.bytes);
    if (!size) return tag;
    const width = Number(tag.match(/\sdata-display-width="(\d+)"/)?.[1] ?? size.width);
    const height = Math.round((size.height * width) / size.width);
    return tag.replace(/\s(?:width|height)="[^"]*"/gi, '').replace(/^<img/i, `<img width="${width}" height="${height}"`);
  });
  if (c.kind === 'html') c.html = stamp(c.html); else for (const p of c.pages) p.html = stamp(p.html);
}

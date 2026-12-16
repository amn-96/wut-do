import type { GuideContent, HttpClient, SavedAsset } from '../types';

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
        else if (r.bytes.length <= limits.maxImageBytes && used + r.bytes.length <= limits.maxGuideBytes) {
          assets[url] = { type, bytes: r.bytes };
          used += r.bytes.length;
        }
      } catch { failed.push(url); }
      onProgress?.(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limits.concurrency, urls.length) }, worker));
  return { assets, failed };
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
 * a reader reserves the right box before the image decodes and nothing shifts while a long guide scrolls.
 */
export function sizeImages(c: GuideContent): void {
  const assets = c.assets;
  if (!assets || (c.kind !== 'html' && c.kind !== 'pages')) return;
  const stamp = (html: string) => html.replace(/<img\b[^>]*?\ssrc="([^"]+)"[^>]*>/gi, (tag, src: string) => {
    const size = assets[decodeAttr(src)] && imageSize(assets[decodeAttr(src)]!.bytes);
    return size ? tag.replace(/\s(?:width|height)="[^"]*"/gi, '').replace(/^<img/i, `<img width="${size.width}" height="${size.height}"`) : tag;
  });
  if (c.kind === 'html') c.html = stamp(c.html); else for (const p of c.pages) p.html = stamp(p.html);
}

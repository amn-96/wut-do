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
 * would break a limit is left out, and the reader falls back to the remote URL.
 */
export async function fetchAssets(
  http: Required<Pick<HttpClient, 'getBytes'>>,
  urls: string[],
  limits: AssetLimits,
  onProgress?: (done: number, total: number) => void,
): Promise<Record<string, SavedAsset>> {
  const out: Record<string, SavedAsset> = {};
  let used = 0, done = 0, next = 0;
  const worker = async () => {
    while (next < urls.length) {
      const url = urls[next++]!;
      try {
        const r = await http.getBytes(url);
        const type = r.type.split(';')[0]!.trim().toLowerCase();
        if (r.status < 400 && type.startsWith('image/') && r.bytes.length <= limits.maxImageBytes && used + r.bytes.length <= limits.maxGuideBytes) {
          out[url] = { type, bytes: r.bytes };
          used += r.bytes.length;
        }
      } catch { /* left remote */ }
      onProgress?.(++done, urls.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limits.concurrency, urls.length) }, worker));
  return out;
}

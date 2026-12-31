import { looksBlocked, parseHtml, resolveUrl } from '../html';
import { type GuidePage, type HttpClient, type ProviderId, ProviderError } from '../types';

/** GET a page and turn block/HTTP failures into ProviderErrors. Shared by every site folder. */
export async function fetchText(http: HttpClient, provider: ProviderId, url: string): Promise<string> {
  const res = await http.get(url);
  if (looksBlocked(res.status, res.text)) throw new ProviderError(provider, 'blocked', `blocked (${res.status}) at ${url}`);
  if (res.status >= 400) throw new ProviderError(provider, 'http', `HTTP ${res.status} at ${url}`, res.status);
  return res.text;
}

export async function fetchDoc(http: HttpClient, provider: ProviderId, url: string): Promise<Document> {
  return parseHtml(await fetchText(http, provider, url));
}

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A page the site blocks (and the user did not clear) is skipped rather than failing the guide, so the rest still downloads. */
export async function fetchPageOrSkip(http: HttpClient, provider: ProviderId, stub: Pick<GuidePage, 'title' | 'url' | 'group'>, build: (doc: Document) => GuidePage): Promise<GuidePage> {
  try {
    return build(await fetchDoc(http, provider, stub.url));
  } catch (e) {
    if (!(e instanceof ProviderError && e.code === 'blocked')) throw e;
    return { ...stub, html: '<p><em>Not downloaded.</em></p>', missing: true };
  }
}

const MAX_IMAGE_PX = 1024;

/** Point `img` at the largest copy in its `srcset` up to 1024px wide, keeping the size the site shows it at. */
export function sharpen(img: Element): void {
  const shown = Number(img.getAttribute('width'));
  let best: { url: string; width: number } | undefined;
  for (const [, url, size, unit] of (img.getAttribute('srcset') ?? '').matchAll(/(\S+)\s+([\d.]+)([wx])/g)) {
    const width = unit === 'w' ? Number(size) : Number(size) * shown;
    if (width <= MAX_IMAGE_PX && width > (best?.width ?? 0)) best = { url: url!, width };
  }
  if (!best) return;
  img.setAttribute('src', best.url);
  img.removeAttribute('data-src');
  if (shown) img.setAttribute('data-display-width', String(shown));
}

/** Make image sources and links absolute so saved HTML stands alone. Lazy-loaded images carry the real URL in `data-src`. */
export function absolutizeUrls(el: Element, base: string): void {
  for (const img of Array.from(el.querySelectorAll('img'))) {
    const src = img.getAttribute('data-src') || img.getAttribute('src');
    if (src) img.setAttribute('src', resolveUrl(src, base));
    img.removeAttribute('srcset');
  }
  for (const a of Array.from(el.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href')!;
    if (!href.startsWith('#') && !/^(javascript|mailto):/i.test(href)) a.setAttribute('href', resolveUrl(href, base));
  }
}

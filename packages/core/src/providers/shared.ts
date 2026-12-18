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

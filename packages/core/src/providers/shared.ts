import { looksBlocked, parseHtml, resolveUrl } from '../html';
import { type HttpClient, type ProviderId, ProviderError } from '../types';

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

/** Cloudflare starts challenging partway through a long multi-page guide; back off and retry a blocked page rather than lose the whole download. */
export async function fetchDocRetrying(http: HttpClient, provider: ProviderId, url: string, backoffMs: number[]): Promise<Document> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchDoc(http, provider, url);
    } catch (e) {
      if (!(e instanceof ProviderError && e.code === 'blocked') || attempt >= backoffMs.length) throw e;
      await sleep(backoffMs[attempt]!);
    }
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

import { looksBlocked, parseHtml } from '../html';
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

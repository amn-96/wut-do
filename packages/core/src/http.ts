import type { BytesResponse, HttpClient, HttpResponse } from './types';

export const DEFAULT_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36';

export class FetchHttpClient implements HttpClient {
  async get(url: string, opts?: { headers?: Record<string, string> }): Promise<HttpResponse> {
    const res = await fetch(url, { headers: { 'user-agent': DEFAULT_UA, ...opts?.headers }, redirect: 'follow' });
    return { status: res.status, text: await res.text(), url: res.url };
  }
  async getBytes(url: string): Promise<BytesResponse> {
    const res = await fetch(url, { headers: { 'user-agent': DEFAULT_UA }, redirect: 'follow' });
    return { status: res.status, type: res.headers.get('content-type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) };
  }
}

/** Browser dev client: routes through the guide-shelf server to dodge CORS. */
export class ProxyHttpClient implements HttpClient {
  constructor(private proxyBase: string) {}
  async get(url: string, opts?: { headers?: Record<string, string> }): Promise<HttpResponse> {
    const res = await fetch(`${this.proxyBase}/api/v1/proxy?url=${encodeURIComponent(url)}`, {
      headers: opts?.headers,
    });
    return { status: res.status, text: await res.text(), url: res.headers.get('x-final-url') ?? url };
  }
  /** `bytes=1` makes the server return the raw body even for browser-fetched (Cloudflare) hosts. */
  async getBytes(url: string): Promise<BytesResponse> {
    const res = await fetch(`${this.proxyBase}/api/v1/proxy?bytes=1&url=${encodeURIComponent(url)}`);
    return { status: res.status, type: res.headers.get('content-type') ?? '', bytes: new Uint8Array(await res.arrayBuffer()) };
  }
}

import { CapacitorHttp, registerPlugin } from '@capacitor/core';
import { DEFAULT_UA, FallbackHttpClient, type BytesResponse, type HttpClient, type HttpResponse } from '@guide-shelf/core';

interface FetchTiming { ms: number; challenged: boolean; interactive: boolean }
interface WebViewFetchPlugin {
  get(options: { url: string }): Promise<HttpResponse & FetchTiming>;
  getBytes(options: { url: string }): Promise<{ status: number; type: string; base64: string } & FetchTiming>;
}
const webView = registerPlugin<WebViewFetchPlugin>('WebViewFetch');

/** Cloudflare-managed hosts that only a real browser engine can read; same list as the server's BROWSER_HOSTS. */
const BROWSER_HOSTS = ['gamefaqs.gamespot.com', 'www.neoseeker.com', 'www.zeldadungeon.net'];

/** One line per request, newest last, for the debug view in Settings. */
export const fetchLog: string[] = [];
const log = (line: string) => { fetchLog.push(`${new Date().toLocaleTimeString()} ${line}`); if (fetchLog.length > 40) fetchLog.shift(); };

const timing = (url: string, t: FetchTiming) => { if (t.challenged) log(`challenge ${new URL(url).hostname} cleared ${t.ms}ms${t.interactive ? ' with the user' : ''}`); };
const header = (headers: Record<string, string>, name: string) => Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

/** Cloudflare hosts through the WebView plugin, everything else through plain native HTTP (no CORS, no browser needed). */
class DeviceHttpClient implements Required<HttpClient> {
  async get(url: string): Promise<HttpResponse> {
    if (BROWSER_HOSTS.includes(new URL(url).hostname)) {
      const page = await webView.get({ url });
      timing(url, page);
      return { status: page.status, text: page.text, url: page.url };
    }
    const res = await CapacitorHttp.get({ url, headers: { 'user-agent': DEFAULT_UA }, responseType: 'text' });
    return { status: res.status, text: String(res.data), url: res.url };
  }
  async getBytes(url: string): Promise<BytesResponse> {
    if (BROWSER_HOSTS.includes(new URL(url).hostname)) {
      const image = await webView.getBytes({ url });
      timing(url, image);
      return { status: image.status, type: image.type, bytes: Uint8Array.from(atob(image.base64), (char) => char.charCodeAt(0)) };
    }
    const res = await CapacitorHttp.get({ url, headers: { 'user-agent': DEFAULT_UA }, responseType: 'arraybuffer' });
    return { status: res.status, type: header(res.headers, 'content-type'), bytes: Uint8Array.from(atob(res.data), (char) => char.charCodeAt(0)) };
  }
}

export const createDeviceHttp = (server?: Required<HttpClient>) => new FallbackHttpClient(new DeviceHttpClient(), server, log);

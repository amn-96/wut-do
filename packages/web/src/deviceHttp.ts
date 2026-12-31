import { CapacitorHttp, registerPlugin } from '@capacitor/core';
import { BROWSER_HOSTS, BrowserFetcher, DEFAULT_UA, FallbackHttpClient, SITE_AGENTS, SITE_COOKIES, type BrowserDriver, type ByteHttpClient, type BytesResponse, type HttpResponse } from '@wutdo/core';

interface WebViewFetchPlugin {
  open(call: { host: string }): Promise<void>;
  navigate(call: { host: string; url: string; referer?: string }): Promise<{ status: number }>;
  evaluate(call: { host: string; script: string }): Promise<{ json: string }>;
  showPrompt(call: { host: string }): Promise<{ cancelled: boolean }>;
  hidePrompt(call: { host: string }): Promise<void>;
}
const webView = registerPlugin<WebViewFetchPlugin>('WebViewFetch');

const LOG_KEY = 'wutdo.log';
const LOG_LINES = 300;

/** One line per request or crash, newest last, for the debug view and Export log. Kept in localStorage so it outlives the process. */
export const fetchLog: string[] = JSON.parse(localStorage.getItem(LOG_KEY) ?? '[]');
export const log = (line: string) => {
  fetchLog.push(`${new Date().toLocaleString()} ${line}`);
  if (fetchLog.length > LOG_LINES) fetchLog.shift();
  localStorage.setItem(LOG_KEY, JSON.stringify(fetchLog));
};

const header = (headers: Record<string, string>, name: string) => Object.entries(headers).find(([key]) => key.toLowerCase() === name)?.[1] ?? '';

/** A WebView that never answers (a script in a page that navigated away) would otherwise stall the host's queue for good. */
const within = <T>(call: Promise<T>) => Promise.race([call, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('WebView did not answer')), 60_000))]);

const webViewDriver: BrowserDriver = {
  open: (host) => webView.open({ host }),
  navigate: async (host, url, referer) => (await within(webView.navigate({ host, url, referer }))).status,
  evaluate: async (host, script) => JSON.parse((await within(webView.evaluate({ host, script }))).json),
  prompt: { show: async (host) => (await webView.showPrompt({ host })).cancelled, hide: (host) => webView.hidePrompt({ host }) },
};
const browser = new BrowserFetcher(webViewDriver, { log });

/** Cloudflare hosts through the hidden WebViews, everything else through plain native HTTP (no CORS, no browser needed). */
class DeviceHttpClient implements ByteHttpClient {
  get(url: string): Promise<HttpResponse> {
    if (BROWSER_HOSTS.includes(new URL(url).hostname)) return browser.get(url);
    const cookie = SITE_COOKIES[new URL(url).hostname];
    return CapacitorHttp.get({ url, headers: { 'user-agent': SITE_AGENTS[new URL(url).hostname] ?? DEFAULT_UA, ...(cookie && { cookie }) }, responseType: 'text' }).then((res) => ({ status: res.status, text: String(res.data), url: res.url }));
  }
  async getBytes(url: string): Promise<BytesResponse> {
    if (BROWSER_HOSTS.includes(new URL(url).hostname)) return browser.getBytes(url);
    const res = await CapacitorHttp.get({ url, headers: { 'user-agent': SITE_AGENTS[new URL(url).hostname] ?? DEFAULT_UA }, responseType: 'arraybuffer' });
    return { status: res.status, type: header(res.headers, 'content-type'), bytes: Uint8Array.from(atob(res.data), (char) => char.charCodeAt(0)) };
  }
}

export const createDeviceHttp = (requestLog = log) => new FallbackHttpClient(new DeviceHttpClient(), undefined, requestLog);

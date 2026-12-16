import { sleep } from './providers/shared';
import type { BytesResponse, HttpClient, HttpResponse } from './types';

/** Cloudflare-managed hosts that only a real browser engine can read. */
export const BROWSER_HOSTS = ['gamefaqs.gamespot.com', 'www.neoseeker.com', 'www.zeldadungeon.net'];

/**
 * One view per host, all of it on the site: the driver blocks every request to other hosts except `challenges.cloudflare.com`
 * (ad frames refresh themselves and cancel loads in flight, which aborts Android System WebView 133).
 */
export interface BrowserDriver {
  open(host: string): Promise<void>;
  /** Resolves with the main-frame HTTP status once the page has loaded; rejects if the main frame fails to load. */
  navigate(host: string, url: string, referer?: string): Promise<number>;
  /** Runs `script` (an expression, possibly a promise) in the host's page and returns its JSON-serializable value. */
  evaluate<T>(host: string, script: string): Promise<T>;
  /** Brings the host's view in front for the user; resolves true if the user cancelled, false once hidden. */
  showPrompt(host: string): Promise<boolean>;
  hidePrompt(host: string): Promise<void>;
}

export interface BrowserFetcherOptions {
  /** Whether a human can be asked to tick a challenge that does not clear by itself. */
  interactive: boolean;
  /** Parallel in-page fetches per host (images); pages are always one at a time. */
  imageConcurrency?: () => number;
  log?: (line: string) => void;
}

const CHALLENGE = /Just a moment|Attention Required|Security check/i;
const TITLE = /<title[^>]*>([^<]*)/i;
const AUTO_CLEAR_MS = 15_000, USER_CLEAR_MS = 120_000, PAGE_LOAD_MS = 45_000, HOST_GAP_MS = 800;

const quoted = (url: string) => JSON.stringify(url);
const pageScript = (url: string) => `fetch(${quoted(url)},{credentials:'include'}).then(r=>r.arrayBuffer().then(b=>({status:r.status,url:r.url,`
  + `challenged:!!r.headers.get('cf-mitigated'),text:new TextDecoder((/charset=([^;]+)/i.exec(r.headers.get('content-type')||'')||[])[1]||'utf-8').decode(b)}))).catch(()=>({status:0}))`;
const bytesScript = (url: string) => `fetch(${quoted(url)},{credentials:'include'}).then(r=>r.blob().then(b=>new Promise(done=>{const f=new FileReader();`
  + `f.onload=()=>done({status:r.status,type:b.type,base64:f.result.split(',')[1]||''});f.readAsDataURL(b)}))).catch(()=>({status:0}))`;
const TITLE_SCRIPT = `document.readyState==='loading'?null:document.title`;

/** Runs exclusive work alone and shared work up to `limit` at a time, in arrival order. */
class Lane {
  private running = 0;
  private alone = false;
  private waiting: Array<{ exclusive: boolean; start: () => void }> = [];
  constructor(private limit: () => number) {}

  async run<T>(exclusive: boolean, work: () => Promise<T>): Promise<T> {
    await new Promise<void>((start) => { this.waiting.push({ exclusive, start }); this.admit(); });
    try { return await work(); } finally { this.running--; this.alone = false; this.admit(); }
  }

  private admit() {
    for (let next = this.waiting[0]; next && !this.alone && (next.exclusive ? this.running === 0 : this.running < this.limit()); next = this.waiting[0]) {
      this.waiting.shift();
      this.running++;
      this.alone = next.exclusive;
      next.start();
    }
  }
}

/**
 * Fetches Cloudflare-protected sites through a real browser (their clearance is bound to Chromium's TLS fingerprint). Each host's
 * homepage is loaded once to clear any challenge; later pages and images are same-origin `fetch()`es from that cleared page, and
 * only a challenged answer falls back to a full navigation. Navigations run alone on a host: replacing a view's load while other
 * loads are in flight crashes Android System WebView 133.
 */
export class BrowserFetcher implements HttpClient {
  private lanes = new Map<string, Lane>();
  private warmed = new Set<string>();
  private lastOk = new Map<string, string>();
  private lastEnd = new Map<string, number>();

  constructor(private driver: BrowserDriver, private options: BrowserFetcherOptions) {}

  /** Forget warmed hosts after the driver dropped its views. */
  reset() { this.warmed.clear(); }

  get(url: string): Promise<HttpResponse> {
    const host = new URL(url).hostname;
    return this.lane(host).run(true, async () => {
      await sleep(Math.max(0, HOST_GAP_MS - (Date.now() - (this.lastEnd.get(host) ?? 0))));
      try { return await this.fetchPage(host, url); } finally { this.lastEnd.set(host, Date.now()); }
    });
  }

  /** An HTML answer to an image request is a challenge, reported as 403. */
  async getBytes(url: string): Promise<BytesResponse> {
    const host = new URL(url).hostname;
    if (!this.warmed.has(host)) await this.lane(host).run(true, () => this.warm(host));
    const reply = await this.lane(host).run(false, () => this.driver.evaluate<{ status: number; type: string; base64: string }>(host, bytesScript(url)));
    if (reply.status === 0) throw new Error(`browser fetch failed: ${url}`);
    if (reply.type.startsWith('text/html')) {
      this.warmed.delete(host);
      return { status: reply.status < 400 ? 403 : reply.status, type: reply.type, bytes: new Uint8Array() };
    }
    return { status: reply.status, type: reply.type, bytes: Uint8Array.from(atob(reply.base64), (char) => char.charCodeAt(0)) };
  }

  private lane(host: string): Lane {
    let lane = this.lanes.get(host);
    if (!lane) this.lanes.set(host, lane = new Lane(() => this.options.imageConcurrency?.() ?? 1));
    return lane;
  }

  private async fetchPage(host: string, url: string): Promise<HttpResponse> {
    if (this.warmed.has(host)) {
      const quick = await this.fetchInPage(host, url);
      if (quick) return quick;
    }
    await this.warm(host);
    const referer = this.lastOk.get(host) ?? `https://${host}/`;
    let { status, challenged } = await this.load(host, url, referer);
    if (await this.challenged(host)) return { status: 403, ...await this.snapshot(host) };
    if (challenged) ({ status } = await this.load(host, url, referer));
    const page = await this.snapshot(host);
    this.lastOk.set(host, page.url);
    return { status, ...page };
  }

  /** Null if the answer was a challenge or the fetch failed, so the caller navigates instead. */
  private async fetchInPage(host: string, url: string): Promise<HttpResponse | null> {
    const reply = await this.driver.evaluate<{ status: number; url: string; text: string; challenged: boolean }>(host, pageScript(url));
    if (reply.status === 0 || reply.challenged || CHALLENGE.test(TITLE.exec(reply.text)?.[1] ?? '')) return null;
    return { status: reply.status, text: reply.text, url: reply.url };
  }

  /** Loads the host's homepage once, like a real visit: a cold deep link gets challenged or a degraded page. */
  private async warm(host: string) {
    if (this.warmed.has(host)) return;
    await this.driver.open(host);
    await this.load(host, `https://${host}/`);
    if (await this.challenged(host)) return;
    this.warmed.add(host);
    this.lastOk.set(host, await this.driver.evaluate<string>(host, 'location.href'));
  }

  private async load(host: string, url: string, referer?: string) {
    const status = await this.driver.navigate(host, url, referer);
    return { status, challenged: await this.awaitClear(host) };
  }

  private snapshot(host: string) {
    return Promise.all([
      this.driver.evaluate<string>(host, 'document.documentElement.outerHTML'),
      this.driver.evaluate<string>(host, 'location.href'),
    ]).then(([text, url]) => ({ text, url }));
  }

  private async challenged(host: string) {
    return CHALLENGE.test(await this.driver.evaluate<string>(host, 'document.title'));
  }

  /** Waits for a challenge to clear, asking the user for help if it does not; true if there was a challenge. */
  private async awaitClear(host: string): Promise<boolean> {
    const began = Date.now();
    let challenged = false, prompted = false, cancelled = false;
    while (!cancelled) {
      const title = await this.driver.evaluate<string | null>(host, TITLE_SCRIPT);
      const waited = Date.now() - began;
      if (title === null ? waited > PAGE_LOAD_MS : !CHALLENGE.test(title)) break;
      challenged ||= title !== null;
      if (challenged && waited > AUTO_CLEAR_MS + (this.options.interactive ? USER_CLEAR_MS : 0)) break;
      if (challenged && this.options.interactive && waited > AUTO_CLEAR_MS && !prompted) {
        prompted = true;
        void this.driver.showPrompt(host).then((userCancelled) => { cancelled = userCancelled; });
      }
      await sleep(500);
    }
    if (prompted) await this.driver.hidePrompt(host);
    if (challenged) this.options.log?.(`challenge ${host} ${Date.now() - began}ms${prompted ? ' with the user' : ''}`);
    return challenged;
  }
}

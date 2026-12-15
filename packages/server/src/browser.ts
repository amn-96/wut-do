import { chromium, type BrowserContext, type Page } from 'playwright-core';

/**
 * Cloudflare-protected sites (GameFAQs, Neoseeker, Zelda Dungeon) 403 any non-browser client, and the cf_clearance cookie
 * is bound to the browser's TLS fingerprint (replaying it over curl still 403s; verified). So these hosts are fetched with a
 * real Chromium. One shared context keeps the clearance cookie, so later fetches skip the challenge.
 *
 * Notes from probing: default headless UA ("HeadlessChrome") stays stuck on "Just a moment"; a normal UA passes in ~3-6s.
 */
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

// Serialize per host: keeps request rate polite and avoids racing the challenge.
const tails = new Map<string, Promise<unknown>>();
function serialize<T>(host: string, fn: () => Promise<T>): Promise<T> {
  const run = (tails.get(host) ?? Promise.resolve()).catch(() => {}).then(fn);
  tails.set(host, run);
  return run;
}

// Last successfully loaded URL per host, sent as Referer so requests look like in-site navigation.
const lastOk = new Map<string, string>();

// Hosts whose homepage has been loaded in this context. A cold first request straight to a deep URL gets challenged or served a
// degraded page (GameFAQs search returns its empty "popular games" page), so each host is warmed up once like a real visit.
const warmed = new Set<string>();

const isChallenge = (title: string) => /Just a moment|Attention Required|Security check/i.test(title);

export interface BrowserResponse { status: number; text: string; url: string }
export interface BrowserBytes { status: number; type: string; bytes: Buffer }

export interface BrowserOptions { chromiumPath?: string; sandbox: boolean; idleMs: number; allowHosts: string[] }

/**
 * Chromium starts on the first request and closes after `idleMs` without one (it is the one big memory user). Cookies survive the
 * restart, so a cleared Cloudflare challenge is not repeated.
 */
export function createBrowser(options: BrowserOptions) {
  let ctx: Promise<BrowserContext> | undefined;
  let cookies: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;
  let active = 0;
  let idleTimer: NodeJS.Timeout | undefined;

  function context(): Promise<BrowserContext> {
    ctx ??= (async () => {
      const browser = await chromium.launch({
        executablePath: options.chromiumPath,
        headless: true,
        // Playwright adds --no-sandbox unless told otherwise.
        chromiumSandbox: options.sandbox,
        args: ['--disable-blink-features=AutomationControlled', '--disable-dev-shm-usage', '--disable-gpu'],
      });
      browser.on('disconnected', () => { ctx = undefined; });
      const context = await browser.newContext({ userAgent: UA, locale: 'en-US', storageState: cookies });
      // Navigations stay on allowlisted hosts (a redirect cannot leave them); page subresources are limited to what a challenge needs.
      await context.route('**/*', (route) => {
        const request = route.request();
        const { protocol, hostname } = new URL(request.url());
        if (request.isNavigationRequest() && request.frame().parentFrame() === null && !options.allowHosts.includes(hostname)) return route.abort('blockedbyclient');
        if (protocol !== 'https:' || (!request.isNavigationRequest() && ['image', 'media', 'font'].includes(request.resourceType()))) return route.abort('blockedbyclient');
        return route.continue();
      });
      return context;
    })();
    return ctx;
  }

  async function closeIfIdle() {
    if (active > 0 || !ctx) return;
    const closing = await ctx;
    ctx = undefined;
    cookies = await closing.storageState();
    await closing.browser()?.close();
  }

  /** Runs `work` on a fresh page of the shared context, serialized per host. */
  function withPage<T>(host: string, work: (page: Page) => Promise<T>): Promise<T> {
    return serialize(host, async () => {
      clearTimeout(idleTimer);
      active++;
      try {
        const page = await (await context()).newPage();
        try { return await work(page); } finally { await page.close(); }
      } finally {
        active--;
        idleTimer = setTimeout(() => closeIfIdle().catch(() => {}), options.idleMs);
      }
    });
  }

  async function get(url: string): Promise<BrowserResponse> {
    const host = new URL(url).hostname;
    return withPage(host, async (page) => {
      if (!warmed.has(host)) {
        await page.goto(`https://${host}/`, { waitUntil: 'domcontentloaded', timeout: 30_000 });
        for (let i = 0; i < 10 && isChallenge(await page.title()); i++) await page.waitForTimeout(2000);
        if (!isChallenge(await page.title())) { warmed.add(host); lastOk.set(host, page.url()); }
      }
      const referer = lastOk.get(host) ?? `https://${host}/`;
      let res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000, referer });
      let challenged = false;
      for (let i = 0; i < 10 && isChallenge(await page.title()); i++) { challenged = true; await page.waitForTimeout(2000); }
      if (isChallenge(await page.title())) return { status: 403, text: await page.content(), url: page.url() };
      // The challenge redirect can drop the original query string; re-request once cleared.
      if (challenged) res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000, referer });
      lastOk.set(host, page.url());
      return { status: res?.status() ?? 200, text: await page.content(), url: page.url() };
    });
  }

  /**
   * Raw body of a Cloudflare-hosted resource (GameFAQs map images are `/map/<id>?raw=1` on the main host). Same context, warm-up
   * and per-host queue as page fetches; an HTML answer to an image request means a challenge, reported as 403.
   */
  async function getBytes(url: string): Promise<BrowserBytes> {
    const host = new URL(url).hostname;
    return withPage(host, async (page) => {
      const res = await page.goto(url, { waitUntil: 'load', timeout: 30_000, referer: lastOk.get(host) ?? `https://${host}/` });
      if (!res) return { status: 502, type: '', bytes: Buffer.alloc(0) };
      const type = res.headers()['content-type'] ?? '';
      if (type.startsWith('text/html')) return { status: res.status() < 400 ? 403 : res.status(), type, bytes: Buffer.alloc(0) };
      return { status: res.status(), type, bytes: await res.body() };
    });
  }

  return { get, getBytes, close: () => { clearTimeout(idleTimer); return closeIfIdle(); } };
}

export type Browser = ReturnType<typeof createBrowser>;

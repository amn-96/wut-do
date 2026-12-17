import { BrowserFetcher, type BrowserDriver } from '@game-guide-duo/core';
import { chromium, type BrowserContext, type Page } from 'playwright-core';

/**
 * Playwright Chromium as the shared fetcher's driver; every fetching rule lives in core's BrowserFetcher. The default headless UA
 * ("HeadlessChrome") stays stuck on "Just a moment"; a normal UA passes in ~3-6s.
 */
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

export interface BrowserOptions { chromiumPath?: string; sandbox: boolean; idleMs: number; imageConcurrency: number }

/**
 * Chromium starts on the first request and closes after `idleMs` without one (it is the one big memory user). Cookies survive the
 * restart, so a cleared Cloudflare challenge is not repeated.
 */
export function createBrowser(options: BrowserOptions) {
  let context: Promise<BrowserContext> | undefined;
  let cookies: Awaited<ReturnType<BrowserContext['storageState']>> | undefined;
  let idleTimer: NodeJS.Timeout | undefined;
  const pages = new Map<string, Promise<Page>>();

  function launch(): Promise<BrowserContext> {
    context ??= (async () => {
      const browser = await chromium.launch({
        executablePath: options.chromiumPath,
        headless: true,
        // Playwright adds --no-sandbox unless told otherwise.
        chromiumSandbox: options.sandbox,
        args: ['--disable-blink-features=AutomationControlled', '--disable-dev-shm-usage', '--disable-gpu'],
      });
      browser.on('disconnected', () => { context = undefined; pages.clear(); fetcher.reset(); });
      return browser.newContext({ userAgent: UA, locale: 'en-US', storageState: cookies });
    })();
    return context;
  }

  function page(host: string): Promise<Page> {
    let opened = pages.get(host);
    if (!opened) {
      opened = launch().then(async (launched) => {
        const created = await launched.newPage();
        await created.route('**/*', (route) => {
          const request = route.request();
          const { protocol, hostname } = new URL(request.url());
          const onSite = hostname === host || hostname === 'challenges.cloudflare.com';
          const heavy = !request.isNavigationRequest() && ['image', 'media', 'font'].includes(request.resourceType());
          return protocol !== 'https:' || !onSite || heavy ? route.abort('blockedbyclient') : route.continue();
        });
        return created;
      });
      pages.set(host, opened);
    }
    return opened;
  }

  async function closeIdle() {
    if (!context) return;
    const closing = await context;
    context = undefined;
    pages.clear();
    fetcher.reset();
    cookies = await closing.storageState();
    await closing.browser()?.close();
  }

  async function active<T>(work: () => Promise<T>): Promise<T> {
    clearTimeout(idleTimer);
    try { return await work(); } finally { idleTimer = setTimeout(() => closeIdle().catch(() => {}), options.idleMs); }
  }

  const driver: BrowserDriver = {
    open: (host) => active(async () => { await page(host); }),
    navigate: (host, url, referer) => active(async () => (await (await page(host)).goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000, referer }))?.status() ?? 200),
    evaluate: (host, script) => active(async () => (await page(host)).evaluate(script)),
  };
  const fetcher = new BrowserFetcher(driver, { imageConcurrency: () => options.imageConcurrency });

  return { fetcher, close: () => { clearTimeout(idleTimer); return closeIdle(); } };
}

export type Browser = ReturnType<typeof createBrowser>;

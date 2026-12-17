import { BrowserFetcher, type BrowserDriver } from '@wutdo/core';
import { chromium, type BrowserContext, type Page } from 'playwright-core';

/**
 * Playwright Chromium as the shared fetcher's driver; every fetching rule lives in core's BrowserFetcher. The default headless UA
 * ("HeadlessChrome") stays stuck on "Just a moment"; a normal UA passes in ~3-6s.
 */
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

/** Playwright's errors when Chromium (or the tab) died under a call. */
export const BROWSER_GONE = /has been closed|Target crashed/;

export interface BrowserOptions { chromiumPath?: string; sandbox: boolean; idleMs: number; imageConcurrency: number; onCrash?: () => void }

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
    if (context) return context;
    const launching: Promise<BrowserContext> = (async () => {
      const browser = await chromium.launch({
        executablePath: options.chromiumPath,
        headless: true,
        // Playwright adds --no-sandbox unless told otherwise.
        chromiumSandbox: options.sandbox,
        args: ['--disable-blink-features=AutomationControlled', '--disable-dev-shm-usage', '--disable-gpu'],
      });
      // closeIdle and discard have already moved on from this browser; anything else is a crash.
      browser.on('disconnected', () => { if (forget(launching)) options.onCrash?.(); });
      return browser.newContext({ userAgent: UA, locale: 'en-US', storageState: cookies });
    })();
    context = launching;
    return launching;
  }

  function forget(dead: Promise<BrowserContext>) {
    if (context !== dead) return false;
    context = undefined;
    pages.clear();
    fetcher.reset();
    return true;
  }

  /** A call failed on a dead browser or tab: the next call opens a new one rather than waiting for 'disconnected'. */
  async function discard(host: string) {
    const current = context;
    const alive = (await current?.catch(() => undefined))?.browser()?.isConnected();
    if (current && !alive) { if (forget(current)) options.onCrash?.(); }
    else pages.delete(host);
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

  async function active<T>(host: string, work: () => Promise<T>): Promise<T> {
    clearTimeout(idleTimer);
    try {
      return await work();
    } catch (e) {
      if (BROWSER_GONE.test((e as Error).message)) await discard(host);
      throw e;
    } finally {
      idleTimer = setTimeout(() => closeIdle().catch(() => {}), options.idleMs);
    }
  }

  const driver: BrowserDriver = {
    open: (host) => active(host, async () => { await page(host); }),
    navigate: (host, url, referer) => active(host, async () => (await (await page(host)).goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000, referer }))?.status() ?? 200),
    evaluate: (host, script) => active(host, async () => (await page(host)).evaluate(script)),
  };
  const fetcher = new BrowserFetcher(driver, { imageConcurrency: () => options.imageConcurrency });

  return { fetcher, close: () => { clearTimeout(idleTimer); return closeIdle(); } };
}

export type Browser = ReturnType<typeof createBrowser>;

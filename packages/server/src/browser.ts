import { chromium, type BrowserContext } from 'playwright-core';
import { config } from './config.js';

/**
 * Cloudflare-protected sites (GameFAQs, Neoseeker, Zelda Dungeon) 403 any non-browser client, and the cf_clearance cookie
 * is bound to the browser's TLS fingerprint (replaying it over curl still 403s; verified). So these hosts are fetched with a
 * real Chromium. One persistent context keeps the clearance cookie, so later fetches skip the challenge.
 *
 * Notes from probing: default headless UA ("HeadlessChrome") stays stuck on "Just a moment"; a normal UA passes in ~3-6s.
 */
const UA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';

let ctx: Promise<BrowserContext> | undefined;
function context(): Promise<BrowserContext> {
  ctx ??= (async () => {
    const browser = await chromium.launch({
      executablePath: config.chromiumPath,
      headless: true,
      args: ['--no-sandbox', '--disable-blink-features=AutomationControlled'],
    });
    browser.on('disconnected', () => { ctx = undefined; });
    return browser.newContext({ userAgent: UA, locale: 'en-US' });
  })();
  return ctx;
}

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

export function browserGet(url: string): Promise<BrowserResponse> {
  return serialize(new URL(url).hostname, async () => {
    const page = await (await context()).newPage();
    try {
      const host = new URL(url).hostname;
      if (!warmed.has(host)) {
        await page.goto(`https://${host}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        for (let i = 0; i < 10 && isChallenge(await page.title()); i++) await page.waitForTimeout(2000);
        if (!isChallenge(await page.title())) { warmed.add(host); lastOk.set(host, page.url()); }
      }
      const referer = lastOk.get(host) ?? `https://${host}/`;
      let res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000, referer });
      let challenged = false;
      for (let i = 0; i < 10 && isChallenge(await page.title()); i++) { challenged = true; await page.waitForTimeout(2000); }
      if (isChallenge(await page.title())) return { status: 403, text: await page.content(), url: page.url() };
      // The challenge redirect can drop the original query string; re-request once cleared.
      if (challenged) res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45_000, referer });
      lastOk.set(host, page.url());
      return { status: res?.status() ?? 200, text: await page.content(), url: page.url() };
    } finally {
      await page.close();
    }
  });
}

export interface BrowserBytes { status: number; type: string; bytes: Buffer }

/**
 * Raw body of a Cloudflare-hosted resource (GameFAQs map images are `/map/<id>?raw=1` on the main host). Same context, warm-up
 * and per-host queue as page fetches; an HTML answer to an image request means a challenge, reported as 403.
 */
export function browserGetBytes(url: string): Promise<BrowserBytes> {
  return serialize(new URL(url).hostname, async () => {
    const page = await (await context()).newPage();
    try {
      const host = new URL(url).hostname;
      const res = await page.goto(url, { waitUntil: 'load', timeout: 45_000, referer: lastOk.get(host) ?? `https://${host}/` });
      if (!res) return { status: 502, type: '', bytes: Buffer.alloc(0) };
      const type = res.headers()['content-type'] ?? '';
      if (type.startsWith('text/html')) return { status: res.status() < 400 ? 403 : res.status(), type, bytes: Buffer.alloc(0) };
      return { status: res.status(), type, bytes: await res.body() };
    } finally {
      await page.close();
    }
  });
}

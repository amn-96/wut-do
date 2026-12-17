import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserFetcher, type BrowserDriver } from '../src/browser';

const URL_A = 'https://site.test/guide?id=1';
const settle = <T>(work: Promise<T>) => Promise.all([work, vi.advanceTimersByTimeAsync(300_000)]).then(([value]) => value);

/** A scriptable browser: `titles` is consumed one per title poll, then the last one repeats. */
function fakeDriver(script: { titles?: string[]; pageReply?: () => object; bytesReply?: () => Promise<object> | object; navigate?: () => Promise<number>; noPrompt?: boolean } = {}) {
  const calls: string[] = [];
  const titles = [...(script.titles ?? ['Home'])];
  let current = titles[0];
  const driver: BrowserDriver = {
    open: async (host) => { calls.push(`open ${host}`); },
    navigate: async (_host, url, referer) => { calls.push(`navigate ${url} ${referer ?? ''}`.trim()); return script.navigate ? script.navigate() : 200; },
    evaluate: (async (_host: string, code: string) => {
      if (code.includes('readyState')) return current = titles.length > 1 ? titles.shift() : titles[0];
      if (code.includes('FileReader')) { calls.push('image'); return script.bytesReply?.() ?? { status: 200, type: 'image/png', base64: btoa('\x07') }; }
      if (code.includes('cf-mitigated')) { calls.push('inpage'); return script.pageReply?.() ?? { status: 200, url: URL_A, text: '<title>Guide</title>', challenged: false }; }
      if (code.includes('outerHTML')) return '<html>loaded</html>';
      if (code.includes('location.href')) return URL_A;
      return current;
    }) as BrowserDriver['evaluate'],
    prompt: script.noPrompt ? undefined : { show: vi.fn(async () => { calls.push('prompt'); return false; }), hide: async () => { calls.push('unprompt'); } },
  };
  return { driver, calls };
}

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('BrowserFetcher', () => {
  it('waits out a challenge, then reloads the page it cleared on', async () => {
    const { driver, calls } = fakeDriver({ noPrompt: true, titles: ['Home', 'Just a moment...', 'Just a moment...', 'Home'] });
    const log: string[] = [];
    const response = await settle(new BrowserFetcher(driver, { log: (line) => log.push(line) }).get(URL_A));
    expect(response).toMatchObject({ status: 200, text: '<html>loaded</html>' });
    expect(calls.filter((call) => call.startsWith('navigate'))).toEqual(['navigate https://site.test/', `navigate ${URL_A} ${URL_A}`, `navigate ${URL_A} ${URL_A}`]);
    expect(log[0]).toMatch(/^challenge site\.test/);
  });

  it('asks the user only when a challenge outlasts the automatic wait, and 403s if they cancel', async () => {
    const { driver, calls } = fakeDriver({ titles: ['Just a moment...'] });
    vi.mocked(driver.prompt!.show).mockResolvedValueOnce(true);
    const response = await settle(new BrowserFetcher(driver, {}).get(URL_A));
    expect(response.status).toBe(403);
    expect(driver.prompt!.show).toHaveBeenCalledTimes(2);
    expect(calls.filter((call) => call === 'unprompt')).toHaveLength(2);
  });

  it('fetches in the cleared page, and navigates only when that answer is a challenge', async () => {
    let challenged = false;
    const { driver, calls } = fakeDriver({ pageReply: () => ({ status: challenged ? 403 : 200, url: URL_A, text: '<title>Guide</title>', challenged }) });
    const fetcher = new BrowserFetcher(driver, {});
    await settle(fetcher.get(URL_A));
    calls.length = 0;
    await settle(fetcher.get(URL_A));
    expect(calls).toEqual(['inpage']);

    challenged = true;
    await settle(fetcher.get(URL_A));
    expect(calls.filter((call) => call.startsWith('navigate'))).toHaveLength(1);
  });

  it('fails the fetch when the main frame fails to load', async () => {
    const { driver } = fakeDriver({ navigate: () => Promise.reject(new Error('net::ERR_NAME_NOT_RESOLVED')) });
    const failed = new BrowserFetcher(driver, {}).get(URL_A).catch((error: Error) => error.message);
    expect(await settle(failed)).toMatch(/ERR_NAME_NOT_RESOLVED/);
  });

  it('paces pages per host but lets images through back to back', async () => {
    const { driver } = fakeDriver();
    const fetcher = new BrowserFetcher(driver, {});
    await settle(fetcher.get(URL_A));
    const pageEnd = Date.now();
    await vi.advanceTimersByTimeAsync(0);
    const second = fetcher.get(URL_A);
    await vi.advanceTimersByTimeAsync(700);
    expect(Date.now() - pageEnd).toBeLessThan(800);
    await settle(second);

    const imagesStart = Date.now();
    const images = await Promise.all([1, 2, 3].map((n) => fetcher.getBytes(`https://site.test/img${n}.png`)));
    expect(Date.now() - imagesStart).toBe(0);
    expect(images.map((image) => [...image.bytes])).toEqual([[7], [7], [7]]);
  });

  it('never navigates a host while its in-page fetches are in flight', async () => {
    const releases: Array<() => void> = [];
    const { driver, calls } = fakeDriver({
      bytesReply: () => new Promise((resolve) => releases.push(() => resolve({ status: 200, type: 'image/png', base64: '' }))),
      pageReply: () => ({ status: 403, url: URL_A, text: '', challenged: true }),
    });
    const fetcher = new BrowserFetcher(driver, { imageConcurrency: () => 2 });
    await settle(fetcher.get(URL_A));
    calls.length = 0;

    const images = [1, 2].map((n) => fetcher.getBytes(`https://site.test/img${n}.png`));
    const page = fetcher.get(URL_A);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(calls).toEqual(['image', 'image']);

    releases.forEach((release) => release());
    await settle(Promise.all([...images, page]));
    expect(calls.slice(2)[0]).toBe('inpage');
    expect(calls.filter((call) => call.startsWith('navigate'))).not.toHaveLength(0);
  });

  it('runs at most imageConcurrency images at once', async () => {
    let running = 0, peak = 0;
    const { driver } = fakeDriver({ bytesReply: async () => { peak = Math.max(peak, ++running); await new Promise((r) => setTimeout(r, 5)); running--; return { status: 200, type: 'image/png', base64: '' }; } });
    const fetcher = new BrowserFetcher(driver, { imageConcurrency: () => 3 });
    await settle(Promise.all(Array.from({ length: 10 }, (_, n) => fetcher.getBytes(`https://site.test/${n}.png`))));
    expect(peak).toBe(3);
  });

  it('reports an HTML answer to an image request as a 403 and re-warms next time', async () => {
    let html = true;
    const { driver, calls } = fakeDriver({ bytesReply: () => (html ? { status: 200, type: 'text/html', base64: '' } : { status: 200, type: 'image/png', base64: btoa('\x07') }) });
    const fetcher = new BrowserFetcher(driver, {});
    expect((await settle(fetcher.getBytes('https://site.test/a.png'))).status).toBe(403);
    html = false;
    expect([...(await settle(fetcher.getBytes('https://site.test/a.png'))).bytes]).toEqual([7]);
    expect(calls.filter((call) => call === 'navigate https://site.test/')).toHaveLength(2);
  });

  describe('backoff', () => {
    const tick = async <T>(work: Promise<T>) => {
      let done = false;
      void work.then(() => { done = true; }, () => { done = true; });
      while (!done) await vi.advanceTimersByTimeAsync(100);
      return work;
    };
    const PNG = { status: 200, type: 'image/png', base64: btoa('\x07') };

    it('retries a throttled page after the Retry-After the site sent', async () => {
      const stamps: number[] = [];
      const replies = [{ status: 429, url: URL_A, text: '', challenged: false, retryAfter: '5' }, { status: 200, url: URL_A, text: '<title>Guide</title>', challenged: false }];
      const { driver } = fakeDriver({ pageReply: () => { stamps.push(Date.now()); return replies.shift() ?? replies[0]!; } });
      const fetcher = new BrowserFetcher(driver, {});
      await tick(fetcher.get(URL_A));
      const response = await tick(fetcher.get(URL_A));
      expect(response.status).toBe(200);
      expect(stamps).toHaveLength(2);
      expect(stamps[1]! - stamps[0]!).toBeGreaterThanOrEqual(5000);
    });

    it('gives up on images after two retries and doubles the pause on each consecutive throttle', async () => {
      const stamps: number[] = [];
      const { driver, calls } = fakeDriver({ bytesReply: () => { stamps.push(Date.now()); return { status: 429, type: 'text/html', base64: '' }; } });
      const log: string[] = [];
      const response = await tick(new BrowserFetcher(driver, { log: (line) => log.push(line) }).getBytes('https://site.test/a.png'));
      expect(response.status).toBe(429);
      expect(calls.filter((call) => call === 'image')).toHaveLength(3);
      expect(stamps[1]! - stamps[0]!).toBeGreaterThanOrEqual(2000);
      expect(stamps[2]! - stamps[1]!).toBeGreaterThanOrEqual(4000);
      expect(log.filter((line) => line.startsWith('throttled'))).toHaveLength(3);
    });

    it('holds the next request to a host back after a block, and resets once one succeeds', async () => {
      const stamps: number[] = [];
      let blocked = true;
      const { driver } = fakeDriver({ bytesReply: () => { stamps.push(Date.now()); return blocked ? { status: 200, type: 'text/html', base64: '' } : PNG; } });
      const fetcher = new BrowserFetcher(driver, {});
      expect((await tick(fetcher.getBytes('https://site.test/a.png'))).status).toBe(403);
      blocked = false;
      await tick(fetcher.getBytes('https://site.test/a.png'));
      expect(stamps[1]! - stamps[0]!).toBeGreaterThanOrEqual(2000);
      await tick(fetcher.getBytes('https://site.test/b.png'));
      expect(stamps[2]! - stamps[1]!).toBeLessThan(2000);
    });
  });
});

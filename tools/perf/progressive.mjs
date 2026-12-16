#!/usr/bin/env node
// Desktop benchmark and correctness harness for opening guides, in Chromium with CPU throttling (no device).
//   npx tsx tools/perf/seed-guides.ts /tmp/gs/guides.json
//   node tools/perf/progressive.mjs <dist-dir> <label> [--cpu 4] [--size 640x480] [--scenarios large,medium,text,contents]
// <dist-dir> is a `vite build` of packages/web. Prints and writes tools/perf/results/progressive-<label>.json.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { chromium } from 'playwright-core';

const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const [dist, label] = argv;
const cpu = Number(flag('cpu', '4'));
const [width, height] = flag('size', '640x480').split('x').map(Number);
const withTrace = argv.includes('--trace');
const scenarios = flag('scenarios', 'large,medium,text,contents').split(',');
const guides = JSON.parse(readFileSync(process.env.GUIDES ?? '/tmp/gs/guides.json', 'utf8'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const server = createServer((req, res) => {
  const raw = new URL(req.url, 'http://x').pathname, path = raw === '/' ? '/index.html' : raw;
  try {
    const body = readFileSync(join(dist, path));
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;

const game = (key, title, guide, position) => ({
  key: `zeldadungeon:${key}`, title, sources: [{ provider: 'zeldadungeon', gameId: key }], meta: {}, pinned: false, finished: false, lastGuide: `zeldadungeon:${key}`,
  guides: [{ key: `zeldadungeon:${key}`, savedAt: Date.now(), bytes: 1, bookmarks: [], position, ref: { provider: 'zeldadungeon', id: key, gameId: key, title, gameTitle: title, format: guide.kind === 'txt' ? 'txt' : 'html', url: `https://x/${key}/` } }],
});
const SCENARIOS = {
  large: { key: 'large', title: 'Large scroll', body: guides.large, mode: 'scroll', position: { page: 9, frac: 0.35 } },
  medium: { key: 'medium', title: 'Medium scroll', body: guides.medium, mode: 'scroll', position: { page: 3, frac: 0.5 } },
  text: { key: 'text', title: 'Text guide', body: guides.text, mode: 'scroll', position: { line: 4000 } },
  contents: { key: 'contents', title: 'Contents page', body: guides.medium, mode: 'contents', position: { page: 3, frac: 0.5 } },
};

const SEED = `async ({ game, body, bodyKey }) => {
  await new Promise((resolve, reject) => {
    const req = indexedDB.open('guide-shelf', 3);
    req.onupgradeneeded = () => { for (const [n, o] of [['meta', { keyPath: 'key' }], ['body', undefined], ['state', undefined], ['games', { keyPath: 'key' }]]) if (!req.result.objectStoreNames.contains(n)) req.result.createObjectStore(n, o); };
    req.onsuccess = () => {
      const tx = req.result.transaction(['games', 'body', 'state'], 'readwrite');
      tx.objectStore('games').put(game); tx.objectStore('body').put(body, bodyKey); tx.objectStore('state').put(true, 'games-migrated');
      tx.oncomplete = () => { req.result.close(); resolve(); }; tx.onerror = () => reject(tx.error);
    };
  });
}`;

const INIT = `
window.__m = { long: [], frames: [], ready: 0, frameReady: 0 };
new PerformanceObserver((l) => l.getEntries().forEach((e) => __m.long.push({ at: e.startTime, ms: e.duration }))).observe({ type: 'longtask' });
const start = document.startViewTransition?.bind(document);
document.startViewTransition = (cb) => { const t = start(cb); t.ready.then(() => { __m.ready = performance.now(); }).catch(() => {}); return t; };
window.addEventListener('gs-frame-ready', () => { __m.frameReady = performance.now(); });
`;

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/path/to/chrome', args: ['--enable-features=ViewTransition'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {};

for (const name of scenarios) {
  const sc = SCENARIOS[name];
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: false });
  await ctx.route('**/*', (route) => (route.request().url().startsWith(url) ? route.continue() : route.fulfill({ body: PNG, contentType: 'image/png' })));
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  await page.addInitScript(`localStorage.setItem('guide-shelf.settings', JSON.stringify({ pageMode: '${sc.mode}', theme: 'dark', chromeHideSec: 0, dimSec: 0 }))`);
  await page.goto(url);
  const bodyKey = `zeldadungeon:${sc.key}`;
  await page.evaluate(`(${SEED})(${JSON.stringify({ game: game(sc.key, sc.title, sc.body, sc.position), body: sc.body, bodyKey })})`);
  await page.reload();
  await page.waitForSelector('.tile');
  await sleep(1500);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.evaluate(() => { __m.long.length = 0; });
  if (withTrace) await browser.startTracing(page, { categories: ['devtools.timeline'] });
  const t0 = await page.evaluate(() => { const t = performance.now(); document.querySelector('.tile-main').click(); return t; });
  await page.waitForFunction(() => document.querySelector('iframe.html-guide, .text-reader, .reader pre, .reader'), null, { timeout: 30000 });
  await sleep(300);
  const frameStats = await page.evaluate(() => ({ ready: __m.ready, frameReady: __m.frameReady }));
  const scrollBurst = async () => {
    await page.evaluate(() => { __m.frames = []; __m.stop = false; let last = performance.now(); const tick = (now) => { __m.frames.push(now - last); last = now; if (!__m.stop) requestAnimationFrame(tick); }; requestAnimationFrame(tick); });
    await page.mouse.move(width / 2, height / 2);
    const until = Date.now() + 2000;
    while (Date.now() < until) { await page.mouse.wheel(0, 120); await sleep(16); }
    return page.evaluate(() => { __m.stop = true; const gaps = __m.frames.slice(1).sort((a, b) => a - b); return { n: gaps.length, p50: gaps[Math.floor(gaps.length * 0.5)], p95: gaps[Math.floor(gaps.length * 0.95)], max: gaps.at(-1), over33: gaps.filter((g) => g > 33).length }; });
  };
  // Scroll jank while the background fill is still running, then again once it has settled.
  const gaps = await scrollBurst();
  const longs = await page.evaluate(([t]) => __m.long.map((l) => ({ at: l.at - t, ms: l.ms })), [t0]);
  const pendingAfterBurst = await page.evaluate(() => document.querySelector('iframe.html-guide')?.contentDocument?.querySelectorAll('.gs-pending').length);
  const report = { long: longs, gaps };
  await sleep(4000);
  const settled = await scrollBurst();
  if (withTrace) {
    const events = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
    const main = events.find((e) => e.name === 'thread_name' && e.args.name === 'CrRendererMain')?.tid;
    const t = events.find((e) => e.name === 'EventDispatch' && e.tid === main)?.ts ?? 0;
    console.log(name, 'big events', JSON.stringify(events.filter((e) => e.tid === main && e.ph === 'X' && e.dur > (Number(process.env.BIG) || 15000)).map((e) => [e.name, Math.round((e.ts - t) / 1000), Math.round(e.dur / 1000)])));
    const sums = {};
    for (const e of events) if (e.tid === main && e.ph === 'X' && e.dur > 2000) sums[e.name] = [(sums[e.name]?.[0] ?? 0) + e.dur / 1000, (sums[e.name]?.[1] ?? 0) + 1];
    console.log(name, 'trace ms,count (events >2ms)', JSON.stringify(Object.fromEntries(Object.entries(sums).sort((a, b) => b[1][0] - a[1][0]).slice(0, 12).map(([k, v]) => [k, [Math.round(v[0]), v[1]]]))));
  }
  const filled = await page.evaluate(() => { const d = document.querySelector('iframe.html-guide')?.contentDocument; return d ? { sections: d.querySelectorAll('section.gs-page').length, pending: d.querySelectorAll('.gs-pending').length, height: d.documentElement.scrollHeight } : null; });
  out[name] = {
    tapToAnimationMs: Math.round(frameStats.ready - t0), tapToFrameReadyMs: frameStats.frameReady ? Math.round(frameStats.frameReady - t0) : null,
    longestTaskMs: Math.round(Math.max(0, ...report.long.map((l) => l.ms))), longTasks: report.long.length, longTasksOver100: report.long.filter((l) => l.ms > 100).length,
    scroll: report.gaps, pendingAfterBurst, settled, filled, longTaskList: report.long.map((l) => [Math.round(l.at), Math.round(l.ms)]),
  };
  console.log(name, JSON.stringify(out[name]));
  await ctx.close();
}
await browser.close();
server.close();
mkdirSync('tools/perf/results', { recursive: true });
writeFileSync(`tools/perf/results/progressive-${label}.json`, JSON.stringify({ cpu, width, height, out }, null, 1));

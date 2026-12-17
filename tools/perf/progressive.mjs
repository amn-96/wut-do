#!/usr/bin/env node
// Desktop benchmark and correctness harness for opening guides, in Chromium with CPU throttling (no device).
//   npx tsx tools/perf/seed-guides.ts /tmp/gs/guides.json
//   node tools/perf/progressive.mjs <dist-dir> <label> [--cpu 4] [--size 640x480] [--scenarios large,medium,text,contents] [--trace] [--check]
// --check runs the correctness checks on the large guide (position restore, jumps into unfilled pages, find, font, theme, mode switch) instead of timing.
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
const check = argv.includes('--check');
const scenarios = flag('scenarios', 'large,medium,text,contents').split(',');
const guides = JSON.parse(readFileSync(process.env.GUIDES ?? '/tmp/gs/guides.json', 'utf8'));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
/** Saved guides carry each image's real size (ContentService adds width/height), and the mock answers with a placeholder of exactly that size, so layout does not change when images load. */
const sizedImage = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#445"/></svg>`;
const withSizedImages = (guide) => (guide.kind === 'pages' ? { ...guide, pages: guide.pages.map((p) => ({ ...p, html: p.html.replace(/<img\b[^>]*>/gi, (tag) => { const [w, h] = /alt="Heart"/.test(tag) ? [16, 16] : [256, 224]; return tag.replace(/^<img/i, `<img width="${w}" height="${h}"`).replace(/\ssrc="[^"]*"/i, ` src="https://img.test/${w}x${h}.svg"`); }) })) } : guide);
const server = createServer((req, res) => {
  const raw = new URL(req.url, 'http://x').pathname, path = raw === '/' ? '/index.html' : raw;
  try {
    const body = readFileSync(join(dist, path));
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' }).end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise((r) => server.listen(0, r));
const url = `http://localhost:${server.address().port}/`;

const game = (key, title, guide, position, bookmarks = []) => ({
  key: `zeldadungeon:${key}`, title, sources: [{ provider: 'zeldadungeon', gameId: key }], meta: {}, pinned: false, finished: false, lastGuide: `zeldadungeon:${key}`,
  guides: [{ key: `zeldadungeon:${key}`, savedAt: Date.now(), bytes: 1, bookmarks, position, ref: { provider: 'zeldadungeon', id: key, gameId: key, title, gameTitle: title, format: guide.kind === 'txt' ? 'txt' : 'html', url: `https://x/${key}/` } }],
});
const SCENARIOS = {
  large: { key: 'large', title: 'Large scroll', body: withSizedImages(guides.large), mode: 'scroll', position: { page: 9, frac: 0.35 }, bookmarks: [{ id: 'b1', label: 'Chapter 14', pos: { page: 14, frac: 0.5 }, createdAt: 1 }] },
  medium: { key: 'medium', title: 'Medium scroll', body: withSizedImages(guides.medium), mode: 'scroll', position: { page: 3, frac: 0.5 } },
  text: { key: 'text', title: 'Text guide', body: guides.text, mode: 'scroll', position: { line: 4000 } },
  contents: { key: 'contents', title: 'Contents page', body: withSizedImages(guides.medium), mode: 'contents', position: { page: 3, frac: 0.5 } },
};

const SEED = `async ({ game, body, bodyKey }) => {
  await new Promise((resolve, reject) => {
    const req = indexedDB.open('game-guide-duo', 3);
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
if (location.search !== '?free') { const ric = window.requestIdleCallback.bind(window); window.__holdFill = true; window.requestIdleCallback = (cb, o) => ric((deadline) => (window.__holdFill ? setTimeout(() => window.requestIdleCallback(cb, o), 5) : cb(deadline)), o); }
window.addEventListener('gs-frame-ready', () => { __m.frameReady = performance.now(); });
`;


/** Page-side helpers: the text at the reading line, the section there, and fill progress. */
const PROBE = `window.__p = {
  frame: () => document.querySelector('iframe.html-guide'),
  line: () => { const f = __p.frame(), d = f.contentDocument, y = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) + 8 - f.getBoundingClientRect().top;
    for (let dy = 0; dy < 120; dy += 6) for (const x of [40, 200, 400]) { const r = d.caretRangeFromPoint(x, y + dy); const text = r?.startContainer.data?.trim(); if (text) return { sec: r.startContainer.parentElement.closest('section.gs-page')?.id, text: text.slice(0, 40) }; }
    return {}; },
  pending: () => __p.frame().contentDocument.querySelectorAll('.gs-pending').length,
  secTop: (id) => { const f = __p.frame(); return f.getBoundingClientRect().top + f.contentDocument.getElementById(id).offsetTop - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) + 8); },
  secFrac: (id) => { const f = __p.frame(), el = f.contentDocument.getElementById(id), bar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--bar-h')) + 8; return (bar - f.getBoundingClientRect().top - el.offsetTop) / el.offsetHeight; },
}`;

async function runChecks(page, reseed) {
  const out = {};
  try { await runAll(page, reseed, out); } catch (err) { out.stoppedAt = String(err.message).split('\n')[0]; }
  return out;
}

async function runAll(page, reseed, out) {
if (check) scenarios.splice(0, scenarios.length, 'large');
  const line = () => page.evaluate(() => __p.line());
  const filled = async () => { await page.evaluate(() => { window.__holdFill = false; }); await page.waitForFunction(() => __p.pending() === 0, null, { timeout: 60000 }); };
  const release = () => page.evaluate(() => { window.__holdFill = false; });
  const same = (a, b) => a.sec === b.sec && a.text === b.text;
  await page.evaluate(PROBE);
  await page.waitForSelector('iframe.html-guide');
  await page.waitForFunction(() => __p.frame().contentDocument.getElementById('gs-page-9') && __p.line().text);
  const first = await line();
  const drift = [];
  const watch = setInterval(async () => { try { drift.push(await line()); } catch {} }, 60);
  await release();
  await filled();
  clearInterval(watch);
  const last = await line();
  out['restore: opens in section 9 near frac .35'] = { first, frac: await page.evaluate(() => __p.secFrac('gs-page-9')) };
  out['no visible shift while filling'] = { samples: drift.length, moved: drift.filter((l) => !same(l, first)).length, endsSame: same(first, last) };

  const open = async (name) => { await page.getByRole('button', { name, exact: false }).first().click(); await sleep(250); };
  const contents = async (title) => { await page.locator('button.section').click(); await sleep(250); await page.getByRole('button', { name: title }).last().click(); await sleep(300); };

  // The jumps go to a page that is still a placeholder, so each starts from a fresh load of the guide.
  const fresh = async () => { await reseed(); await page.reload(); await page.waitForSelector('.tile'); await page.locator('.tile-main').click(); await page.evaluate(PROBE); await page.waitForFunction(() => __p.frame()?.contentDocument?.getElementById('gs-page-9') && __p.line().text); };
  const lastTitle = guides.large.pages.at(-1).title;

  await fresh();
  const wasPending = await page.evaluate(() => __p.frame().contentDocument.getElementById('gs-page-16').classList.contains('gs-pending'));
  await contents(lastTitle);
  let top = await page.evaluate(() => __p.secTop('gs-page-16'));
  await filled(); await sleep(200);
  out['TOC jump into unfilled page'] = { wasPending, topAfterJump: Math.round(top), topAfterFill: Math.round(await page.evaluate(() => __p.secTop('gs-page-16'))), landedOn: (await line()).sec };

  await fresh();
  await page.evaluate(() => __p.frame().contentDocument.getElementById('test-link-page').click());
  await sleep(300);
  top = await page.evaluate(() => __p.secTop('gs-page-16'));
  await filled(); await sleep(200);
  out['in-guide link into unfilled page'] = { topAfterJump: Math.round(top), topAfterFill: Math.round(await page.evaluate(() => __p.secTop('gs-page-16'))) };

  await fresh();
  await page.evaluate(() => __p.frame().contentDocument.getElementById('test-link-anchor').click());
  await sleep(300);
  const anchorTop = () => page.evaluate(() => { const f = __p.frame(); return Math.round(f.getBoundingClientRect().top + f.contentDocument.getElementById('test-anchor').getBoundingClientRect().top); });
  const a1 = await anchorTop();
  await filled(); await sleep(200);
  out['#anchor link into unfilled page'] = { anchorTopAfterJump: a1, anchorTopAfterFill: await anchorTop() };

  await fresh();
  await page.getByRole('button', { name: 'Reader options' }).click(); await sleep(400);
  await page.getByRole('tab', { name: 'Bookmarks' }).click(); await sleep(200);
  await page.getByRole('button', { name: 'Chapter 14' }).first().click();
  await sleep(500);
  out['bookmark jump (page 14, frac .5)'] = { frac: await page.evaluate(() => __p.secFrac('gs-page-14')), pendingBeforeFill: await page.evaluate(() => __p.pending()) };
  await filled(); await sleep(200);
  out['bookmark jump (page 14, frac .5)'].fracAfterFill = await page.evaluate(() => __p.secFrac('gs-page-14'));

  await fresh();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight * 0.8));
  const ms = await page.evaluate(() => new Promise((resolve) => {
    window.__holdFill = false;
    const t0 = performance.now();
    const poll = () => { const id = __p.line().sec; if (id && !__p.frame().contentDocument.getElementById(id).classList.contains('gs-pending')) resolve(Math.round(performance.now() - t0)); else setTimeout(poll, 2); };
    poll();
  }));
  out['scrub into placeholders'] = { msUntilViewportFilled: ms, pendingLeft: await page.evaluate(() => __p.pending()) };
  await filled();

  await fresh();
  await page.getByRole('button', { name: 'Find in guide' }).click();
  await page.getByRole('searchbox', { name: 'Find in guide' }).fill('Zelda');
  await release();
  await page.waitForFunction(() => /\d+\/\d+/.test(document.querySelector('.find small')?.textContent ?? ''), null, { timeout: 60000 });
  out['find (total hits for "Zelda")'] = { counter: await page.locator('.find small').textContent(), pendingAfter: await page.evaluate(() => __p.pending()) };

  await fresh();
  const before = await line();
  const fracBefore = await page.evaluate(() => __p.secFrac('gs-page-9'));
  await page.getByRole('button', { name: 'Reader options' }).click(); await sleep(400);
  for (let k = 0; k < 3; k++) await page.getByRole('button', { name: 'Larger text' }).click();
  await sleep(300);
  const during = await line();
  const pendingDuring = await page.evaluate(() => __p.pending());
  const fracDuring = await page.evaluate(() => __p.secFrac('gs-page-9'));
  await filled(); await sleep(300);
  out['font change (3 steps), changed while pages are still placeholders'] = { pendingDuring, fracBefore: +fracBefore.toFixed(3), fracDuring: +fracDuring.toFixed(3), fracAfterFill: +(await page.evaluate(() => __p.secFrac('gs-page-9'))).toFixed(3), before, during, after: await line() };

  const navy = () => page.evaluate(() => __p.frame().contentDocument.getElementById('test-colored').getAttribute('style'));
  await fresh();
  await filled(); await sleep(200);
  const dark = await navy();
  await fresh();
  await page.evaluate(() => document.documentElement.style.setProperty('--reader-bg', '#fff'));
  await sleep(100);
  await filled(); await sleep(300);
  out['theme: dark flips authored colors; a light bg set before a late fill leaves them'] = { darkTheme: dark, lightSetBeforeFill: await navy() };

  await fresh();
  await filled(); await sleep(200);
  const beforeMode = await line();
  await page.getByRole('button', { name: 'Reader options' }).click(); await sleep(400);
  await page.getByRole('radio', { name: 'Pages' }).click(); await sleep(800);
  const titleInPages = await page.locator('h2.page-title').textContent();
  await page.getByRole('radio', { name: 'Scroll' }).click();
  await page.waitForFunction(() => __p.frame()?.contentDocument?.getElementById('gs-page-9') && __p.line().text, null, { timeout: 20000 });
  await sleep(300);
  out['mode switch scroll -> pages -> scroll'] = { sectionBefore: beforeMode.sec, pagesModeTitle: titleInPages, section9TopAfter: Math.round(await page.evaluate(() => __p.secTop('gs-page-9'))), pendingAfterSwitch: await page.evaluate(() => __p.pending()) };
}

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/path/to/chrome', args: ['--enable-features=ViewTransition'] });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {};

for (const name of scenarios) {
  const sc = SCENARIOS[name];
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: false });
  await ctx.route('**/*', (route) => (route.request().url().startsWith(url) ? route.continue() : route.fulfill({ body: sizedImage(...(route.request().url().match(/(\d+)x(\d+)\.svg/)?.slice(1) ?? [100, 100])), contentType: 'image/svg+xml' })));
  const page = await ctx.newPage();
  await page.addInitScript(INIT);
  await page.addInitScript(`localStorage.setItem('game-guide-duo.settings', JSON.stringify({ pageMode: '${sc.mode}', theme: 'dark', chromeHideSec: 0, dimSec: 0 }))`);
  await page.goto(url + (check ? '' : '?free'));
  const bodyKey = `zeldadungeon:${sc.key}`;
  await page.evaluate(`(${SEED})(${JSON.stringify({ game: game(sc.key, sc.title, sc.body, sc.position, sc.bookmarks), body: sc.body, bodyKey })})`);
  await page.reload();
  await page.waitForSelector('.tile');
  await sleep(1500);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  await page.evaluate(() => { __m.long.length = 0; });
  if (withTrace) await browser.startTracing(page, { categories: ['devtools.timeline'] });
  await page.evaluate(() => {
    __m.shown = [];
    const tick = () => {
      const d = document.querySelector('iframe.html-guide')?.contentDocument;
      const content = d ? (d.body?.innerText.length ?? 0) > 200 : (document.querySelector('.reader')?.innerText.length ?? 0) > 200;
      __m.shown.push([Math.round(performance.now()), Math.round(scrollY), content]);
      if (!__m.stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const t0 = await page.evaluate(() => { const t = performance.now(); document.querySelector('.tile-main').click(); return t; });
  if (check) { console.log(JSON.stringify(await runChecks(page, () => page.evaluate(`(${SEED})(${JSON.stringify({ game: game(sc.key, sc.title, sc.body, sc.position, sc.bookmarks), body: sc.body, bodyKey })})`)), null, 1)); await ctx.close(); continue; }
  await page.waitForFunction(() => document.querySelector('iframe.html-guide, .text-reader, .reader pre, .reader'), null, { timeout: 30000 });
  await sleep(300);
  const shown = await page.evaluate(() => { __m.stop = true; const first = __m.shown.findIndex((f) => f[2]); return { framesWithContentAtTop: __m.shown.filter((f) => f[2] && f[1] < 100).length, firstContentScrollY: first < 0 ? null : __m.shown[first][1], finalScrollY: __m.shown.at(-1)[1] }; });
  await page.evaluate(() => { __m.stop = false; });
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
    shown, scroll: report.gaps, pendingAfterBurst, settled, filled, longTaskList: report.long.map((l) => [Math.round(l.at), Math.round(l.ms)]),
  };
  console.log(name, JSON.stringify(out[name]));
  await ctx.close();
}
await browser.close();
server.close();
if (!check) mkdirSync('tools/perf/results', { recursive: true });
if (!check) writeFileSync(`tools/perf/results/progressive-${label}.json`, JSON.stringify({ cpu, width, height, out }, null, 1));

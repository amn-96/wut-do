#!/usr/bin/env node
// Repeatable UI performance profile of the installed Android app on a handheld, driven over adb and the WebView's DevTools socket.
//   node tools/perf/perf.mjs <label> [--cpu 1,4,6] [--cold 3] [--only panel,scroll-rewrap] [--profile] [--trace]
// --profile adds the top JS self-time functions (V8 sampling profile) of each scenario to the JSON; --trace adds the main thread's
// biggest browser events (layout, style, paint, ...). --only measures just those scenarios (the others still run, unmeasured, so state stays consistent).
// Needs adb on PATH, the device connected (ADB_SERIAL picks one if several are connected), the debug APK installed and saved guides on the device:
// "Chrono Trigger" with a long text guide. Writes tools/perf/results/<label>.json and prints a table. See docs/findings/2026-12-reader-perf.md.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const SERIAL = process.env.ADB_SERIAL;
const PKG = 'io.github.amn_96.wutdo';
const DISPLAY = 2;
const PORT = 9223;
const GAME = 'Chrono Trigger';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => execFileSync('adb', [...(SERIAL ? ['-s', SERIAL] : []), ...args], { encoding: 'utf8', maxBuffer: 1 << 26 });
const sh = (cmd) => adb('shell', cmd);

const argv = process.argv.slice(2);
const flag = (name, fallback) => (argv.includes(`--${name}`) ? argv[argv.indexOf(`--${name}`) + 1] : fallback);
const label = argv.find((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--')) ?? 'run';
const cpuRates = flag('cpu', '1,4,6').split(',').map(Number);
const coldRuns = Number(flag('cold', '3'));
const withProfile = argv.includes('--profile');
const withTrace = argv.includes('--trace');
const only = flag('only', '')?.split(',').filter(Boolean) ?? [];

/** Force-stop and start the app on the bottom screen; `bornAt` is the device clock (ms) just before the start command. */
function launch() {
  sh('input keyevent KEYCODE_WAKEUP');
  sh(`am force-stop ${PKG}`);
  const out = sh(`date +%s%3N; am start -W --display ${DISPLAY} -n ${PKG}/.MainActivity`);
  return { bornAt: Number(out.split('\n')[0]), activityMs: Number(/TotalTime: (\d+)/.exec(out)?.[1]) };
}

/** One DevTools session per app process: this WebView build crashes (SIGTRAP) if a second client attaches or one drops abruptly. */
async function connect() {
  const pid = sh(`pidof ${PKG}`).trim();
  adb('forward', '--remove-all');
  adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
  let pageId;
  for (let tries = 0; !pageId; tries++) {
    try { pageId = (await (await fetch(`http://localhost:${PORT}/json`)).json())[0]?.id; } catch (err) { if (tries > 40) throw err; }
    if (!pageId) await sleep(500);
  }
  const ws = new WebSocket(`ws://localhost:${PORT}/devtools/page/${pageId}`);
  await new Promise((resolve) => ws.once('open', resolve));
  let seq = 0;
  const waiting = new Map();
  const listeners = new Map();
  ws.on('message', (raw) => {
    const reply = JSON.parse(raw);
    if (reply.method) listeners.get(reply.method)?.(reply.params);
    else { waiting.get(reply.id)?.(reply); waiting.delete(reply.id); }
  });
  const on = (method, listener) => listeners.set(method, listener);
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    waiting.set(++seq, (reply) => (reply.error ? reject(new Error(`${method}: ${reply.error.message}`)) : resolve(reply.result)));
    ws.send(JSON.stringify({ id: seq, method, params }));
  });
  const run = async (expression) => {
    const reply = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception?.description ?? reply.exceptionDetails.text);
    return reply.result.value;
  };
  const close = async () => { ws.close(1000); await new Promise((resolve) => ws.once('close', resolve)); };
  return { send, on, run, close };
}

const OBSERVERS = `window.__perf = { long: [], loaf: [] };
for (const [type, key] of [['longtask', 'long'], ['long-animation-frame', 'loaf']]) {
  try { new PerformanceObserver((list) => list.getEntries().forEach((e) => __perf[key].push({ ms: e.duration, block: e.blockingDuration ?? 0 }))).observe({ type }); } catch {}
}`;

const GFX_FIELDS = { frames: /Total frames rendered: (\d+)/, janky: /Janky frames: \d+ \(([\d.]+)%\)/, p50: /50th percentile: (\d+)ms/, p90: /90th percentile: (\d+)ms/, p95: /95th percentile: (\d+)ms/, p99: /99th percentile: (\d+)ms/ };
const gfx = () => {
  const text = sh(`dumpsys gfxinfo ${PKG}`);
  return Object.fromEntries(Object.entries(GFX_FIELDS).map(([name, pattern]) => [name, Number(pattern.exec(text)?.[1] ?? NaN)]));
};

/** Self time per function in a V8 CPU profile, biggest first, in ms. */
function selfTime(profile) {
  const byId = new Map(profile.nodes.map((n) => [n.id, n]));
  const totals = new Map();
  profile.samples.forEach((id, i) => {
    const { functionName, url, lineNumber } = byId.get(id).callFrame;
    const key = `${functionName || '(anonymous)'} ${url.split('/').pop()}:${lineNumber + 1}`;
    totals.set(key, (totals.get(key) ?? 0) + profile.timeDeltas[i] / 1000);
  });
  return [...totals].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([fn, ms]) => `${Math.round(ms)}ms ${fn}`);
}

const BORING = new Set(['RunTask', 'ThreadControllerImpl::RunTask', 'ThreadControllerImpl::DoWork', 'RunMicrotasks', 'v8.run', 'SequenceManager::RunTask']);
/** Biggest browser events on the renderer main thread in a trace, by summed duration. Events nest, so the sums overlap. */
function topEvents(events) {
  const main = events.find((e) => e.ph === 'M' && e.name === 'thread_name' && e.args.name === 'CrRendererMain');
  const totals = new Map();
  for (const e of events) {
    if (e.ph !== 'X' || e.tid !== main?.tid || e.pid !== main?.pid || BORING.has(e.name)) continue;
    const row = totals.get(e.name) ?? { ms: 0, n: 0 };
    totals.set(e.name, { ms: row.ms + e.dur / 1000, n: row.n + 1 });
  }
  return [...totals].sort((a, b) => b[1].ms - a[1].ms).slice(0, 10).map(([name, row]) => `${Math.round(row.ms)}ms ${name} x${row.n}`);
}

async function startSession() {
  const cdp = await connect();
  await cdp.send('Performance.enable');
  if (withProfile) await cdp.send('Profiler.enable');
  await cdp.run(OBSERVERS);
  const pageMetrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  const dpr = await cdp.run('devicePixelRatio');

  const center = async (selector) => JSON.parse(await cdp.run(`(() => { const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return JSON.stringify({ x: (r.left + r.width / 2) * devicePixelRatio, y: (r.top + r.height / 2) * devicePixelRatio }); })()`));
  const tap = async (selector) => {
    // After the idle period the chrome is inert; the first touch only wakes it, so make that touch on the empty left edge.
    if (await cdp.run(`!!document.querySelector(${JSON.stringify(selector)}).closest('[inert]')`)) { sh(`input -d ${DISPLAY} tap 10 ${Math.round(0.9 * 480 * dpr)}`); await sleep(400); }
    const at = await center(selector); sh(`input -d ${DISPLAY} tap ${Math.round(at.x)} ${Math.round(at.y)}`);
  };
  const click = (selector) => cdp.run(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const clickText = (selector, text) => cdp.run(`[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)})).click()`);
  const swipes = (count, towardEnd = true) => {
    const [from, to] = towardEnd ? [Math.round(0.8 * 480 * dpr), Math.round(0.2 * 480 * dpr)] : [Math.round(0.2 * 480 * dpr), Math.round(0.8 * 480 * dpr)];
    return sh(`for i in $(seq ${count}); do input -d ${DISPLAY} swipe 640 ${from} 640 ${to} 150; sleep 0.45; done`);
  };
  const settle = () => cdp.run('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
  const setMotion = (on) => cdp.run(`document.documentElement.${on ? 'removeAttribute' : 'setAttribute'}('data-motion', 'reduce')`);

  let skipping = false;
  /** Run `action` and report what the device and the page did meanwhile. */
  async function measure(action) {
    if (skipping) { await action(); return {}; }
    const traceEvents = [];
    if (withTrace) { cdp.on('Tracing.dataCollected', (chunk) => traceEvents.push(...chunk.value)); await cdp.send('Tracing.start', { categories: 'devtools.timeline', transferMode: 'ReportEvents' }); }
    await cdp.run('__perf.long.length = 0; __perf.loaf.length = 0');
    sh(`dumpsys gfxinfo ${PKG} reset`);
    const before = await pageMetrics();
    if (withProfile) { await cdp.send('Profiler.setSamplingInterval', { interval: 500 }); await cdp.send('Profiler.start'); }
    const started = Date.now();
    const extra = await action();
    const wallMs = Date.now() - started;
    let topBrowserEvents;
    if (withTrace) {
      const finished = new Promise((resolve) => cdp.on('Tracing.tracingComplete', resolve));
      await cdp.send('Tracing.end');
      await finished;
      topBrowserEvents = topEvents(traceEvents);
    }
    const topFunctions = withProfile ? selfTime((await cdp.send('Profiler.stop')).profile) : undefined;
    const after = await pageMetrics();
    const frames = gfx();
    const tasks = await cdp.run('JSON.stringify({ long: __perf.long, loaf: __perf.loaf, nodes: document.getElementsByTagName("*").length })');
    const { long, loaf, nodes } = JSON.parse(tasks);
    const delta = (name) => after[name] - before[name];
    const sum = (rows, key) => rows.reduce((total, row) => total + row[key], 0);
    return {
      ...frames, wallMs, nodes, ...extra, topFunctions, topBrowserEvents,
      longTasks: long.length, longTaskMaxMs: Math.round(Math.max(0, ...long.map((t) => t.ms))),
      loaf: loaf.length, loafMaxMs: Math.round(Math.max(0, ...loaf.map((t) => t.ms))), loafBlockMs: Math.round(sum(loaf, 'block')),
      mainBusyPct: Math.round((100 * delta('TaskDuration') * 1000) / wallMs),
      layouts: delta('LayoutCount'), layoutMs: Math.round(delta('LayoutDuration') * 1000),
      recalcs: delta('RecalcStyleCount'), recalcMs: Math.round(delta('RecalcStyleDuration') * 1000),
      scriptMs: Math.round(delta('ScriptDuration') * 1000),
    };
  }

  const openGuide = () => measure(async () => {
    await click(`[aria-label="${GAME} menu"]`);
    await sleep(400);
    const started = await cdp.run('performance.now()');
    await clickText('.sheet .row', 'Guide and Walkthrough');
    await cdp.run('new Promise((resolve) => { const poll = () => (document.querySelector(".txt-raw .chunk, article .chunk") ? resolve() : setTimeout(poll, 5)); poll(); })');
    await settle();
    return { readyMs: Math.round((await cdp.run('performance.now()')) - started) };
  });
  const backHome = async () => { await click('[aria-label="Back to home"]'); await sleep(800); };
  const until = (condition) => cdp.run(`new Promise((resolve, reject) => { const t0 = performance.now(); const poll = () => (${condition} ? resolve() : performance.now() - t0 > 90000 ? reject(new Error('timed out: ' + ${JSON.stringify(condition)})) : setTimeout(poll, 20)); poll(); })`);
  const openPanel = async () => {
    for (let attempt = 0; attempt < 3; attempt++) {
      await tap('[aria-label="Reader options"]');
      const opened = await cdp.run("new Promise((resolve) => { const t0 = performance.now(); const poll = () => (document.querySelector('.panel.shown') ? resolve(true) : performance.now() - t0 > 3000 ? resolve(false) : setTimeout(poll, 20)); poll(); })");
      if (opened) return sleep(500);
      sh(`input -d ${DISPLAY} tap ${Math.round(0.5 * 640 * dpr)} ${Math.round(0.5 * 480 * dpr)}`); // the bar was hidden: the center tap shows it
      await sleep(600);
    }
    throw new Error('panel will not open');
  };
  const closePanel = async () => { await tap('[aria-label="Close panel"]'); await until("!document.querySelector('.panel.shown')"); await sleep(500); };
  const panelCycle = async (times) => { for (let i = 0; i < times; i++) { await openPanel(); await closePanel(); } };
  /** Flip the rewrap switch and wait until the reader shows the requested mode. */
  const setRewrap = async (on) => {
    if ((await cdp.run('!!document.querySelector("article:not(.off)")')) === on) return;
    await openPanel();
    await tap('.switch[aria-label="Rewrap text"]');
    await until(on ? "document.querySelector('article:not(.off)')" : "document.querySelector('.txt-raw:not(.off)')");
    await sleep(500);
    await closePanel();
  };
  const scrollTo = (fraction) => cdp.run(`window.scrollTo(0, ${fraction} * (document.documentElement.scrollHeight - innerHeight))`);

  const scenarios = {};
  const record = async (name, run) => {
    skipping = only.length > 0 && !only.includes(name);
    scenarios[name] = await run();
    skipping = false;
    if (scenarios[name].frames === undefined) { delete scenarios[name]; return; }
    console.error(`  ${name}: ${scenarios[name].frames} frames, ${scenarios[name].janky}% janky, long tasks ${scenarios[name].longTasks}`);
  };

  return { cdp, measure, record, tap, click, openGuide, backHome, swipes, panelCycle, setRewrap, scrollTo, settle, setMotion, openPanel, closePanel, until, scenarios };
}

/** The scenarios, in an order that ends where it started: home, rewrap off, panel closed. */
async function profile(session) {
  const { cdp, measure, record, tap, openGuide, backHome, swipes, panelCycle, setRewrap, scrollTo, settle, setMotion, openPanel, closePanel, until } = session;
  const wait = sleep;
  const homeScrollable = await cdp.run('document.documentElement.scrollHeight - innerHeight');
  await record('home-scroll', () => measure(() => swipes(6)));
  await cdp.run('scrollTo(0, 0)');
  for (const motion of [false, true]) {
    await setMotion(motion);
    await record(`game-menu${motion ? '+motion' : ''}`, () => measure(async () => {
      for (let i = 0; i < 5; i++) { await tap(`[aria-label="${GAME} menu"]`); await until("document.querySelector('.sheet')"); await wait(600); await tap('.sheet header .icon-btn'); await until("!document.querySelector('.sheet')"); await wait(500); }
    }));
  }
  await setMotion(false);
  await record('open-guide', openGuide);
  const initialY = await cdp.run('scrollY');
  const raw = await cdp.run('!!document.querySelector(".txt-raw:not(.off)")');
  await setRewrap(false);
  await scrollTo(0.4);
  await record('scroll-asauthored', () => measure(() => swipes(10)));
  await record('scroll-asauthored-back', () => measure(() => swipes(10, false)));
  await record('scroll-asauthored-second', () => measure(() => swipes(10)));
  await scrollTo(0);
  await wait(600);
  for (const motion of [false, true]) {
    await setMotion(motion);
    await record(`panel${motion ? '+motion' : ''}`, () => measure(() => panelCycle(5)));
  }
  await setMotion(false);
  await record('rewrap-toggle', () => measure(() => setRewrap(true)));
  await scrollTo(0.4);
  await record('scroll-rewrap', () => measure(() => swipes(10)));
  await record('rewrap-toggle-back', () => measure(() => setRewrap(false)));
  await record('rewrap-toggle-again', () => measure(() => setRewrap(true)));
  await scrollTo(0);
  await wait(600);
  await setRewrap(false);
  await cdp.run(`scrollTo(0, ${initialY})`);
  await settle();
  await backHome();
  return { homeScrollablePx: homeScrollable, wasRaw: raw };
}

async function coldStart() {
  const { bornAt, activityMs } = launch();
  const cdp = await connect();
  await sleep(2500);
  const paints = JSON.parse(await cdp.run(`(async () => {
    const lcp = await new Promise((resolve) => new PerformanceObserver((list) => resolve(list.getEntries().at(-1).startTime)).observe({ type: 'largest-contentful-paint', buffered: true }));
    const fcp = performance.getEntriesByName('first-contentful-paint')[0].startTime;
    return JSON.stringify({ origin: performance.timeOrigin, fcp, lcp, tiles: document.querySelectorAll('.tile').length });
  })()`));
  await cdp.close();
  return { activityMs, toFirstPaintMs: Math.round(paints.origin + paints.fcp - bornAt), toHomeMs: Math.round(paints.origin + Math.max(paints.fcp, paints.lcp) - bornAt), tiles: paints.tiles };
}

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const report = { label, device: SERIAL ?? 'default', date: new Date().toISOString(), cold: [], throttle: {} };

console.error('cold start');
for (let i = 0; i < coldRuns; i++) { report.cold.push(await coldStart()); console.error(' ', report.cold.at(-1)); }
if (coldRuns) report.coldMedianMs = median(report.cold.map((c) => c.toHomeMs));

launch();
await sleep(3000);
const session = await startSession();
const gameMenu = JSON.parse(await session.cdp.run(`JSON.stringify(!!document.querySelector('[aria-label="${GAME} menu"]'))`));
if (!gameMenu) throw new Error(`no ${GAME} tile on the device`);
try {
  for (const rate of cpuRates) {
    console.error(`cpu x${rate}`);
    await session.cdp.send('Emulation.setCPUThrottlingRate', { rate });
    for (const name of Object.keys(session.scenarios)) delete session.scenarios[name];
    const notes = await profile(session);
    report.throttle[rate] = { ...notes, scenarios: structuredClone(session.scenarios) };
  }
} finally {
  await session.cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await session.cdp.close();
  launch();
}

const out = join(dirname(fileURLToPath(import.meta.url)), 'results');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, `${label}.json`), `${JSON.stringify(report, null, 2)}\n`);

const columns = ['frames', 'janky', 'p50', 'p90', 'p95', 'p99', 'longTasks', 'longTaskMaxMs', 'loaf', 'loafMaxMs', 'mainBusyPct', 'layouts', 'layoutMs', 'recalcs', 'recalcMs', 'scriptMs', 'nodes', 'readyMs'];
console.log(`cold start to home (ms): ${report.cold.map((c) => c.toHomeMs).join(', ')}`);
for (const [rate, run] of Object.entries(report.throttle)) {
  console.log(`\ncpu x${rate}\n${['scenario', ...columns].join('\t')}`);
  for (const [name, row] of Object.entries(run.scenarios)) console.log([name, ...columns.map((c) => row[c] ?? '')].join('\t'));
}

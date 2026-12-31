#!/usr/bin/env node
// Profiles the app's WebView on a device over adb + Chrome DevTools Protocol. The app must be in the foreground (not folded) and the device otherwise left alone while it runs.
import { execFileSync } from 'node:child_process';
import WebSocket from 'ws';

const APP_ID = process.env.APP_ID ?? 'io.github.amn_96.wutdo.debug';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const adb = (...args) => execFileSync('adb', [...(process.env.ADB_SERIAL ? ['-s', process.env.ADB_SERIAL] : []), ...args]).toString();
const shell = (cmd) => adb('shell', cmd);

/** The display MainActivity is resumed on: swipes have to be sent there. */
function appDisplay() {
  let display = 0;
  for (const line of shell('dumpsys activity activities').split('\n')) {
    const header = line.match(/^\s*Display #(\d+)/);
    if (header) display = Number(header[1]);
    else if (line.includes('ResumedActivity') && line.includes(`${APP_ID}/`)) return display;
  }
  throw new Error(`${APP_ID} has no resumed activity; is it in the foreground (not folded)?`);
}

let port, ws, geometry, display;
let nextId = 0;
const replies = new Map();
const listeners = new Set();
const send = (method, params = {}) => new Promise((resolve) => { replies.set(++nextId, resolve); ws.send(JSON.stringify({ id: nextId, method, params })); });
const evaluate = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result.result?.value;

async function trace(categories, during) {
  const events = [];
  const done = new Promise((resolve) => listeners.add((msg) => {
    if (msg.method === 'Tracing.dataCollected') events.push(...msg.params.value);
    if (msg.method === 'Tracing.tracingComplete') resolve();
  }));
  await send('Tracing.start', { traceConfig: { includedCategories: categories } });
  await during();
  await send('Tracing.end');
  await done;
  return events;
}

const durations = (events, name) => events.filter((e) => e.name === name && e.dur).map((e) => e.dur / 1000);
const stats = (ms) => {
  const sorted = [...ms].sort((a, b) => a - b);
  return sorted.length ? `n=${sorted.length} p50=${sorted[sorted.length >> 1].toFixed(1)} p95=${sorted[Math.floor(sorted.length * 0.95)].toFixed(1)} max=${sorted.at(-1).toFixed(1)}ms` : 'none';
};

/** `up` scrolls toward the start of the guide (finger moves down). */
function fling(direction) {
  const x = Math.round(geometry.w / 2);
  const [from, to] = [Math.round(geometry.h * 0.2), Math.round(geometry.h * 0.8)];
  shell(`input -d ${display} swipe ${x} ${direction === 'up' ? from : to} ${x} ${direction === 'up' ? to : from} 120`);
}

async function flings(direction, count) {
  for (let i = 0; i < count; i++) { fling(direction); await sleep(1300); }
}

function frameStats() {
  const gfx = shell(`dumpsys gfxinfo ${APP_ID}`);
  const pick = (label) => gfx.match(new RegExp(`${label}: ([^\\n]+)`))?.[1].trim();
  return `frames ${pick('Total frames rendered')} | janky ${pick('Janky frames')} | p50 ${pick('50th percentile')} p95 ${pick('95th percentile')} | slow draw ${pick('Number Slow issue draw commands')} slow UI ${pick('Number Slow UI thread')}`;
}

const resetFrames = () => shell(`dumpsys gfxinfo ${APP_ID} reset`);

/** Puts the reader back where it was and re-sends scroll so the app saves that position, not the test's. */
async function restoring(run) {
  const start = await evaluate('scrollY');
  try { await run(start); } finally { await evaluate(`scrollTo(0, ${start}); dispatchEvent(new Event('scroll'))`); }
}

const describe = () => evaluate(`JSON.stringify({ title: document.querySelector('h1')?.textContent, scrollY: Math.round(scrollY), height: document.documentElement.scrollHeight, elements: document.getElementsByTagName('*').length, iframe: !!document.querySelector('iframe') })`);

const commands = {
  /** Frames and CPU while nobody touches the device: anything above zero is the app drawing on its own. */
  async idle(seconds = '15') {
    const procs = shell('ps -A -o PID,NAME').split('\n').filter((l) => l.includes(APP_ID) || l.includes('webview:sandboxed')).map((l) => l.trim().split(/\s+/)[0]);
    resetFrames();
    const samples = Math.max(1, Math.round(Number(seconds) / 3));
    console.log(shell(`top -b -d 3 -n ${samples} -p ${procs.join(',')}`).split('\n').filter((l) => procs.some((p) => l.trim().startsWith(p))).join('\n'));
    console.log(frameStats());
  },

  /** Real touch flings through the normal input path; Android's frame stats for each direction. */
  async swipes(direction = 'both', count = '4') {
    await restoring(async () => {
      for (const dir of direction === 'both' ? ['down', 'up'] : [direction]) {
        resetFrames();
        await flings(dir, Number(count));
        console.log(dir.padEnd(5), frameStats());
      }
    });
  },

  /** Up flings with and without each CSS override, back to back from the same spot: `ab '.glass { backdrop-filter: none }'`. */
  async ab(...overrides) {
    await restoring(async (start) => {
      for (const css of [null, ...overrides]) {
        await evaluate(`scrollTo(0, ${start})`);
        if (css) await evaluate(`(() => { const s = document.createElement('style'); s.id = 'profile-ab'; s.textContent = ${JSON.stringify(css)}; document.head.append(s); })()`);
        await sleep(600);
        resetFrames();
        await flings('up', 3);
        console.log((css ?? 'baseline').slice(0, 48).padEnd(48), frameStats());
        if (css) await evaluate(`document.getElementById('profile-ab').remove()`);
      }
    });
  },

  /** Composited layers, grouped by size, and GPU draw cost per frame during up flings. Many small layers under a blur are expensive. */
  async layers() {
    await send('LayerTree.enable');
    const tree = new Promise((resolve) => listeners.add((msg) => { if (msg.method === 'LayerTree.layerTreeDidChange' && msg.params.layers) resolve(msg.params.layers); }));
    await evaluate('scrollBy(0, -1); scrollBy(0, 1)');
    const all = await tree;
    await send('LayerTree.disable');
    const bySize = {};
    for (const l of all.filter((l) => l.drawsContent)) { const key = `${Math.round(l.width)}x${Math.round(l.height)}`; bySize[key] = (bySize[key] ?? 0) + 1; }
    console.log(`${all.length} layers; drawing content, by size (device px):`, Object.entries(bySize).sort((a, b) => b[1] - a[1]).map(([size, n]) => `${n}× ${size}`).join(', '));
    await restoring(async () => {
      const events = await trace(['cc', 'viz', 'gpu', 'android_webview'], () => flings('up', 2));
      const frames = durations(events, 'DrawFn_DrawVk').length || durations(events, 'HardwareRenderer::DrawAndSwap').length;
      console.log(`GPU draw (DrawFn_DrawVk): ${stats(durations(events, 'DrawFn_DrawVk'))}; render passes per frame: ${(durations(events, 'DirectRenderer::DrawRenderPass').length / frames).toFixed(1)}`);
    });
  },

  /** Main-thread frame costs during flings, and what ran inside each frame over the budget. */
  async trace(direction = 'up') {
    await restoring(async () => {
      const events = await trace(['devtools.timeline', 'disabled-by-default-devtools.timeline', 'cc', 'blink'], () => flings(direction, 3));
      const frames = events.filter((e) => e.name === 'ProxyMain::BeginMainFrame' && e.dur);
      console.log(`main frames: ${stats(frames.map((e) => e.dur / 1000))}`);
      const noise = /BeginMainFrame|UpdateLifecycle|Animate|serviceScripted|AsyncTask/;
      for (const slow of frames.filter((e) => e.dur > 8000).sort((a, b) => b.dur - a.dur).slice(0, 5)) {
        const inside = events.filter((e) => e.tid === slow.tid && e.ts >= slow.ts && e.ts < slow.ts + slow.dur && e.dur > 1500 && !noise.test(e.name));
        const where = (e) => (e.args?.data?.url ? ` ${e.args.data.functionName || '?'}@${e.args.data.url.split('/').pop()}:${e.args.data.lineNumber + 1}:${e.args.data.columnNumber}` : e.args?.data?.type ? ` ${e.args.data.type}` : '');
        console.log(`  ${(slow.dur / 1000).toFixed(1)}ms:`, inside.slice(0, 8).map((e) => `${e.name} ${(e.dur / 1000).toFixed(1)}${where(e)}`).join(' | '));
      }
      const totals = {};
      for (const e of events) if (e.dur && ['UpdateLayoutTree', 'Layout', 'PrePaint', 'Paint', 'Layerize', 'FunctionCall', 'EventDispatch', 'RasterTask'].includes(e.name)) totals[e.name] = (totals[e.name] ?? 0) + e.dur / 1000;
      console.log('totals ms', JSON.stringify(Object.fromEntries(Object.entries(totals).map(([k, v]) => [k, Math.round(v)]))));
    });
  },

  /** Forced style + layout cost of a DOM change, six runs each: `restyle "document.documentElement.style.setProperty('--x', Math.random() + 'px')"`. */
  async restyle(...snippets) {
    for (const js of snippets) {
      const runs = await evaluate(`(() => { const runs = []; document.body.offsetTop; for (let i = 0; i < 6; i++) { const t = performance.now(); (() => { ${js} })(); document.body.offsetTop; runs.push(performance.now() - t); } return runs.map((r) => r.toFixed(1)).join(' '); })()`);
      console.log(`${js.slice(0, 60).padEnd(60)} ${runs} ms`);
    }
  },
};

async function connect() {
  const pid = (() => { try { return shell(`pidof ${APP_ID}`).trim(); } catch { return ''; } })();
  if (!pid) throw new Error(`${APP_ID} is not running`);
  port = adb('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`).trim();
  const target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page');
  ws = new WebSocket(target.webSocketDebuggerUrl);
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw);
    if (msg.id) replies.get(msg.id)?.(msg);
    else listeners.forEach((listen) => listen(msg));
  });
  await new Promise((r) => ws.on('open', r));
  // Swipes span the middle of the activity's window, so they fit either screen at its own size and density.
  geometry = JSON.parse(await evaluate('JSON.stringify({ w: innerWidth * devicePixelRatio, h: innerHeight * devicePixelRatio })'));
  display = appDisplay();
}

const [name = 'help', ...args] = process.argv.slice(2);
if (!commands[name]) {
  console.log(`usage: profile.mjs <${Object.keys(commands).join('|')}> [args]  (ADB_SERIAL, APP_ID from env)`);
} else {
  try {
    await connect();
    console.log(`display ${display}, ${await describe()}`);
    await commands[name](...args);
  } finally {
    ws?.close();
    if (port) adb('forward', '--remove', `tcp:${port}`);
  }
}

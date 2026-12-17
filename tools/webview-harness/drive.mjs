#!/usr/bin/env node
// Drives the real app's WebViewFetch plugin through DevTools: node drive.mjs <urls-file> [count] [gapMs]
// Env: ADB_SERIAL, PKG (default the .scrape build), PORT, DISPLAY_ID.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import WebSocket from 'ws';

const SERIAL = process.env.ADB_SERIAL ?? '192.168.1.30:5555';
const PKG = process.env.PKG ?? 'io.github.amn_96.gameguideduo.scrape';
const PORT = process.env.PORT ?? '9477';
const adb = (...args) => { try { return execFileSync('adb', ['-s', SERIAL, ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }); } catch { return ''; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const urls = readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean);
const count = Number(process.argv[3] ?? urls.length);
const gap = Number(process.argv[4] ?? 800);

adb('shell', 'input keyevent KEYCODE_WAKEUP');
adb('shell', `am force-stop ${PKG}`);
adb('logcat', '-b', 'all', '-c');
adb('shell', `am start --display ${process.env.DISPLAY_ID ?? 2} -n ${PKG}/io.github.amn_96.gameguideduo.MainActivity`);
await sleep(4000);
const pid = adb('shell', `pidof ${PKG}`).trim();
adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
const pages = await (await fetch(`http://localhost:${PORT}/json`)).json();
const ws = new WebSocket(pages.find((p) => p.type === 'page' && p.url.startsWith('http://localhost')).webSocketDebuggerUrl);
await new Promise((r) => ws.on('open', r));
let nextId = 0;
const pending = new Map();
ws.on('message', (raw) => { const m = JSON.parse(raw); pending.get(m.id)?.(m); });
const evaluate = (expression) => new Promise((resolve) => { const id = ++nextId; pending.set(id, resolve); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } })); });
let dead = false;
ws.on('close', () => { dead = true; });

let okCount = 0;
for (let i = 0; i < count && !dead; i++) {
  const url = urls[i % urls.length];
  const started = Date.now();
  const outcome = await Promise.race([
    evaluate(`Capacitor.Plugins.WebViewFetch.get({url:${JSON.stringify(url)}}).then(r=>JSON.stringify({s:r.status,len:r.text.length,ch:r.challenged,ms:r.ms})).catch(e=>'ERR '+e)`),
    sleep(Number(process.env.TIMEOUT ?? 200000)).then(() => ({ timeout: true })),
  ]);
  const alive = adb('shell', `pidof ${PKG}`).trim();
  console.log(i + 1, Date.now() - started, 'ms', JSON.stringify(outcome.result?.result?.value ?? outcome), alive ? '' : 'PROCESS DEAD');
  if (!alive) break;
  okCount++;
  await sleep(gap);
}
console.log(`RESULT loads=${okCount}/${count}`);
try { adb('forward', '--remove', `tcp:${PORT}`); } catch {}
const crash = adb('logcat', '-d', '-b', 'main').split('\n').filter((l) => /FATAL|dangling|Fatal signal|raw_ptr/.test(l)).slice(0, 6);
console.log(crash.join('\n'));
process.exit(0);

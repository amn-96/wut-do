import { randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { createBrowser } from './browser.js';
import { loadConfig } from './config.js';
import { safeGet } from './guard.js';

if (process.argv[2] === 'keygen') {
  console.log(randomBytes(32).toString('base64url'));
  process.exit(0);
}

const config = loadConfig();

/** `build <source> <game title>`: asks the running hub to archive that game's best guide, as the admin page's Pre-cache does. */
if (process.argv[2] === 'build') {
  const [provider, ...words] = process.argv.slice(3);
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(`http://127.0.0.1:${config.port}/api/v1${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${config.apiKeys[0]}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
    if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
    return res.json();
  };
  const [found] = await call(`/hub/search?${new URLSearchParams({ q: words.join(' '), providers: provider! })}`);
  const game = found?.games[0];
  if (!game) throw new Error(found?.error ?? 'No such game. Usage: build <source> <game title>');
  const [ref] = await call(`/hub/guides?${new URLSearchParams({ provider: provider!, gameId: game.id, title: game.title, url: game.url })}`);
  await call('/hub/precache', { ref });
  console.log(`Queued "${ref.title}" for ${game.title}; progress is on the admin page.`);
  process.exit(0);
}
const browser = createBrowser({ chromiumPath: config.chromiumPath, sandbox: config.chromiumSandbox,
  // Read live, so PUT /settings takes effect without a restart.
  get idleMs() { return config.browserIdleMs; }, get imageConcurrency() { return config.browserImageConcurrency; },
  onCrash: () => console.log(JSON.stringify({ t: new Date().toISOString(), event: 'browser.crash' })) });
const server = serve({ fetch: createApp(config, { browser: browser.fetcher, plain: safeGet }, undefined, { buildPokedex: true }).fetch, port: config.port, hostname: config.host }, (address) =>
  console.log(`wutdo hub on http://${address.address}:${address.port} (${config.apiKeys.length} key(s), sandbox ${config.chromiumSandbox ? 'on' : 'off'})`));

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => { server.close(); browser.close().finally(() => process.exit(0)); });

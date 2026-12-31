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

const browser = createBrowser({ chromiumPath: config.chromiumPath, sandbox: config.chromiumSandbox,
  // Read live, so PUT /settings takes effect without a restart.
  get idleMs() { return config.browserIdleMs; }, get imageConcurrency() { return config.browserImageConcurrency; },
  onCrash: () => console.log(JSON.stringify({ t: new Date().toISOString(), event: 'browser.crash' })) });
const server = serve({ fetch: createApp(config, { browser: browser.fetcher, plain: safeGet }, undefined, { buildPokedex: true }).fetch, port: config.port, hostname: config.host }, (address) =>
  console.log(`wutdo hub on http://${address.address}:${address.port} (${config.apiKeys.length} key(s), sandbox ${config.chromiumSandbox ? 'on' : 'off'})`));

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => { server.close(); browser.close().finally(() => process.exit(0)); });

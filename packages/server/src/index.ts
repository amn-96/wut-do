import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { browserGet, browserGetBytes } from './browser.js';
import { config } from './config.js';

const run = promisify(execFile);
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const app = new Hono().basePath('/api/v1');
app.use('*', cors({ origin: config.corsOrigin, exposeHeaders: ['x-final-url'] }));

app.get('/health', async (c) => {
  let ytdlp: string | null = null;
  try { ytdlp = (await run(config.ytDlpBin, ['--version'])).stdout.trim(); } catch { /* not installed */ }
  return c.json({ ok: true, ytdlp });
});

/**
 * GET /proxy?url=[&bytes=1]  Allowlisted GET. Cloudflare hosts go through headless Chromium (see browser.ts); others use fetch.
 * `bytes=1` asks for the raw body (images); for Chromium hosts that is the network response, not the rendered DOM.
 */
app.get('/proxy', async (c) => {
  const raw = c.req.query('url');
  if (!raw) return c.json({ error: 'url required' }, 400);
  let u: URL;
  try { u = new URL(raw); } catch { return c.json({ error: 'bad url' }, 400); }
  if (u.protocol !== 'https:' || !config.proxyAllowHosts.includes(u.hostname)) return c.json({ error: `host not allowed: ${u.hostname}` }, 403);
  if (config.browserHosts.includes(u.hostname) && c.req.query('bytes') === '1') {
    try {
      const r = await browserGetBytes(u.toString());
      return new Response(new Uint8Array(r.bytes), { status: r.status, headers: { 'content-type': r.type || 'application/octet-stream' } });
    } catch (e) { return c.json({ error: `browser fetch failed: ${String((e as Error).message).slice(0, 200)}` }, 502); }
  }
  if (config.browserHosts.includes(u.hostname)) {
    try {
      const r = await browserGet(u.toString());
      return new Response(r.text, { status: r.status, headers: { 'content-type': 'text/html; charset=utf-8', 'x-final-url': r.url } });
    } catch (e) { return c.json({ error: `browser fetch failed: ${String((e as Error).message).slice(0, 200)}` }, 502); }
  }
  const upstream = await fetch(u, { headers: { 'user-agent': UA }, redirect: 'follow' });
  const body = await upstream.arrayBuffer();
  return new Response(body, {
    status: upstream.status,
    headers: { 'content-type': upstream.headers.get('content-type') ?? 'text/plain', 'x-final-url': upstream.url },
  });
});

/** POST /media/resolve {url}  Metadata + direct stream URLs via yt-dlp. yt-dlp is Python; this cannot run on-device, hence server-side. */
app.post('/media/resolve', async (c) => {
  const { url } = await c.req.json<{ url?: string }>();
  if (!url || !/^https?:\/\//.test(url)) return c.json({ error: 'url required' }, 400);
  try {
    const { stdout } = await run(config.ytDlpBin, ['-J', '--no-playlist', '--', url], { maxBuffer: 32 * 1024 * 1024, timeout: 60_000 });
    const j = JSON.parse(stdout);
    return c.json({
      id: j.id, title: j.title, uploader: j.uploader, duration: j.duration, thumbnail: j.thumbnail, webpageUrl: j.webpage_url,
      formats: (j.formats ?? []).filter((f: any) => f.url && f.vcodec !== 'none' && f.acodec !== 'none')
        .map((f: any) => ({ id: f.format_id, ext: f.ext, height: f.height, url: f.url })),
    });
  } catch (e: any) {
    return c.json({ error: e.code === 'ENOENT' ? 'yt-dlp not installed' : String(e.stderr ?? e.message).slice(0, 300) }, e.code === 'ENOENT' ? 501 : 502);
  }
});

/**
 * POST /ai/chat  Optional passthrough so a browser can reach a self-hosted OpenAI-compatible endpoint without CORS setup.
 * Body: {baseUrl, apiKey?, ...openai chat body}. Key is forwarded, never stored or logged. Streams SSE through untouched.
 */
app.post('/ai/chat', async (c) => {
  const { baseUrl, apiKey, ...body } = await c.req.json<{ baseUrl?: string; apiKey?: string } & Record<string, unknown>>();
  if (!baseUrl) return c.json({ error: 'baseUrl required' }, 400);
  const upstream = await fetch(`${baseUrl.replace(/\/+$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) },
    body: JSON.stringify(body),
  });
  return new Response(upstream.body, { status: upstream.status, headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' } });
});

serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (i) => console.log(`guide-shelf server on http://${i.address}:${i.port}`));

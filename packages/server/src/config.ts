import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { BROWSER_HOSTS } from '@wutdo/core';

/** Minimum length of a key: 32 random bytes as base64url. */
export const KEY_MIN_LENGTH = 43;

const list = (value: string | undefined, fallback = '') => (value ?? fallback).split(',').map((entry) => entry.trim()).filter(Boolean);
const int = (value: string | undefined, fallback: number) => (value ? Number(value) : fallback);

/** First start: a missing key file is created with one new admin key, printed once, so setup needs no separate keygen step. */
function createKeyFile(path: string) {
  const key = randomBytes(32).toString('base64url');
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${key}\n`, { mode: 0o600 });
  console.log(`No API key found. Created an admin key in ${path}:\n${key}`);
}

function loadKeys(env: NodeJS.ProcessEnv): string[] {
  if (env.API_KEYS_FILE && !env.API_KEYS && !existsSync(env.API_KEYS_FILE)) createKeyFile(env.API_KEYS_FILE);
  const fromFile = env.API_KEYS_FILE && existsSync(env.API_KEYS_FILE) ? readFileSync(env.API_KEYS_FILE, 'utf8').split('\n').filter((line) => line.trim() && !line.startsWith('#')) : [];
  const keys = [...list(env.API_KEYS), ...fromFile.map((line) => line.trim())];
  if (!keys.length) throw new Error('No API keys: set API_KEYS or API_KEYS_FILE (generate one with `keygen`)');
  const weak = keys.find((key) => key.length < KEY_MIN_LENGTH);
  if (weak) throw new Error(`API key "${weak.slice(0, 4)}..." is shorter than ${KEY_MIN_LENGTH} characters; generate one with \`keygen\``);
  return keys;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  return {
    port: int(env.PORT, 8787),
    /** The built admin page: `npm run build:hub -w @wutdo/web`, which the image runs. */
    uiDir: env.UI_DIR ?? resolve(import.meta.dirname, '../../web/dist-hub'),
    host: env.HOST ?? '127.0.0.1',
    apiKeys: loadKeys(env),
    /** Allowed browser origins. CORS is not the security boundary (the key is); it only stops other web pages from reading answers. */
    corsOrigins: list(env.CORS_ORIGINS, 'http://localhost,http://localhost:5173'),
    /** Number of reverse proxies in front (0 = none). X-Forwarded-For is trusted only then, counting that many hops from the right. */
    trustedProxyHops: int(env.TRUSTED_PROXY, 0),
    proxyAllowHosts: list(
      env.PROXY_ALLOW_HOSTS,
      // Image hosts: Neoseeker gallery (faqs.), wiki (cdn.staticneo.com) and old HTML guides (i.).
      'gamefaqs.gamespot.com,www.neoseeker.com,faqs.neoseeker.com,i.neoseeker.com,cdn.staticneo.com,www.zeldadungeon.net,retroachievements.org,media.retroachievements.org,github.com,raw.githubusercontent.com,camo.githubusercontent.com,user-images.githubusercontent.com,private-user-images.githubusercontent.com,www.vgmaps.com,pixelguides.org,img.pixelguides.org,bulbapedia.bulbagarden.net,archives.bulbagarden.net,steamcommunity.com,images.steamusercontent.com,shared.fastly.steamstatic.com,cdn2.steamgriddb.com',
    ),
    /** Hosts that need a real browser (Cloudflare). Everything else uses plain fetch. */
    browserHosts: list(env.BROWSER_HOSTS, BROWSER_HOSTS.join(',')),
    /** Exact OpenAI-compatible base URLs /ai/chat may call (they may be on a private network, so the SSRF IP block does not apply). Empty = endpoint off. */
    aiBaseUrls: list(env.AI_ALLOW_BASE_URLS).map((url) => url.replace(/\/+$/, '')),
    /** The hub's own AI model for every connected app (OpenAI-compatible). All unset = off; without `embeddingModel` only guide search is off. */
    hubAi: { baseUrl: (env.OPENAI_BASE_URL ?? '').replace(/\/+$/, ''), apiKey: env.OPENAI_API_KEY ?? '', model: env.OPENAI_MODEL ?? '', embeddingModel: env.OPENAI_EMBEDDING_MODEL ?? '' },
    /** RomM library for the admin page's covers and every connected app; the token stays on the hub (covers are public). Unset = off. */
    romm: { url: env.ROMM_URL ?? '', token: env.ROMM_API_TOKEN ?? '' },
    /** RetroAchievements account for every connected app; the key stays on the hub. Unset = off. */
    ra: { username: env.RA_USERNAME ?? '', apiKey: env.RA_API_KEY ?? '' },
    /** SteamGridDB key for every connected app. Unset = off. */
    sgdb: { apiKey: env.STEAMGRIDDB_API_KEY ?? '' },
    mediaAllowHosts: list(env.MEDIA_ALLOW_HOSTS, 'www.youtube.com,m.youtube.com,youtube.com,youtu.be'),
    chromiumPath: env.CHROMIUM_PATH || undefined,
    /** The Chromium sandbox needs user namespaces (a seccomp profile that allows them inside Docker). Set 0 to run with --no-sandbox. */
    chromiumSandbox: env.CHROMIUM_SANDBOX !== '0',
    /** Close Chromium after this long without a request; it relaunches (with its cookies) on the next one. */
    browserIdleMs: int(env.BROWSER_IDLE_MS, 120_000),
    /** Image fetches in flight at once per Cloudflare host (page loads stay one at a time). */
    browserImageConcurrency: int(env.BROWSER_IMAGE_CONCURRENCY, 4),
    /** Archive-build jobs (cache reads) run at once; fresh pre-cache jobs, which scrape, still run one at a time. */
    jobWorkers: int(env.NUM_JOB_WORKERS, 1),
    /** Disk cache of raw upstream responses lives in `<dataDir>/cache`. */
    dataDir: env.DATA_DIR ?? './data',
    cachePageTtlHours: int(env.CACHE_PAGE_TTL_HOURS, 720),
    cacheImageTtlHours: int(env.CACHE_IMAGE_TTL_HOURS, 2160),
    ytDlpBin: env.YTDLP_BIN ?? 'yt-dlp',
    maxBodyBytes: int(env.MAX_BODY_BYTES, 2 * 1024 * 1024),
    /** Largest guide archive a device may upload (compressed). */
    maxArchiveBytes: int(env.MAX_ARCHIVE_BYTES, 256 * 1024 * 1024),
    maxResponseBytes: int(env.MAX_RESPONSE_BYTES, 25 * 1024 * 1024),
    fetchTimeoutMs: int(env.FETCH_TIMEOUT_MS, 30_000),
    browserTimeoutMs: int(env.BROWSER_TIMEOUT_MS, 90_000),
    aiTimeoutMs: int(env.AI_TIMEOUT_MS, 120_000),
    /** Token buckets: sustained requests per minute and burst size, applied per key and per client IP. */
    ratePerMin: int(env.RATE_PER_MIN, 3000),
    rateBurst: int(env.RATE_BURST, 1000),
    /** Login for the web pages and the web app: no admin. Login is off while HUB_PASSWORD is unset. */
    hubUser: env.HUB_USER ?? '',
    hubPassword: env.HUB_PASSWORD ?? '',
    /** Failed authentications allowed per IP in a 10 minute window before that IP gets 429. */
    authFailuresPer10Min: int(env.AUTH_FAILURES_PER_10_MIN, 10),
  };
}

export type Config = ReturnType<typeof loadConfig>;

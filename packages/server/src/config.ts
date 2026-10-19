export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** Bind to loopback by default: this server fetches arbitrary allowlisted URLs and holds no auth. */
  host: process.env.HOST ?? '127.0.0.1',
  /** '*' allows any origin. Fine on a LAN-locked box; do not combine with a public bind. */
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  proxyAllowHosts: (process.env.PROXY_ALLOW_HOSTS ??
    // Image hosts: Neoseeker gallery (faqs.), wiki (cdn.staticneo.com) and old HTML guides (i.).
    'gamefaqs.gamespot.com,www.neoseeker.com,faqs.neoseeker.com,i.neoseeker.com,cdn.staticneo.com,www.zeldadungeon.net,retroachievements.org,media.retroachievements.org,www.vgmaps.com')
    .split(',').map((h) => h.trim()).filter(Boolean),
  /** Hosts that need a real browser (Cloudflare). Everything else uses plain fetch. */
  browserHosts: (process.env.BROWSER_HOSTS ?? 'gamefaqs.gamespot.com,www.neoseeker.com,www.zeldadungeon.net').split(',').map((h) => h.trim()).filter(Boolean),
  /** Path to a Chromium binary. Unset = playwright-core's own resolution. */
  chromiumPath: process.env.CHROMIUM_PATH || undefined,
  ytDlpBin: process.env.YTDLP_BIN ?? 'yt-dlp',
};

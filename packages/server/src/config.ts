export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** Bind to loopback by default: this server fetches arbitrary allowlisted URLs and holds no auth. */
  host: process.env.HOST ?? '127.0.0.1',
  corsOrigin: process.env.CORS_ORIGIN ?? 'http://localhost:5173',
  proxyAllowHosts: (process.env.PROXY_ALLOW_HOSTS ??
    'gamefaqs.gamespot.com,www.neoseeker.com,www.zeldadungeon.net,retroachievements.org,media.retroachievements.org,www.vgmaps.com')
    .split(',').map((h) => h.trim()).filter(Boolean),
  ytDlpBin: process.env.YTDLP_BIN ?? 'yt-dlp',
};

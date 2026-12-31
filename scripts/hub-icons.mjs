// Renders the hub's favicon and home-screen icons into public-hub/ from docs/branding. Needs rsvg-convert and ImageMagick.
// Run: npm run hub-icons -w @wutdo/web
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crossroadsSvg } from '../docs/branding/4-pixel-crossroads.mjs';

const out = join(import.meta.dirname, '../packages/web/public-hub');
const glyph = readFileSync(join(import.meta.dirname, '../docs/branding/4-pixel-crossroads-glyph.svg'), 'utf8').match(/ d="([^"]+)"/)[1];
const png = (svg, size) => execFileSync('rsvg-convert', ['-w', String(size), '-h', String(size)], { input: svg });

// the glyph follows the browser's light/dark tab bar
writeFileSync(join(out, 'favicon.svg'), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="crispEdges"><style>path{fill:#2b1d3a}@media(prefers-color-scheme:dark){path{fill:#fff}}</style><path d="${glyph}"/></svg>\n`);
writeFileSync(join(out, 'favicon.ico'), execFileSync('magick', ['png:-', '-define', 'icon:auto-resize=48,32,16', 'ico:-'], { input: png(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="crispEdges"><rect width="24" height="24" fill="#9bdcff"/><path fill="#2b1d3a" d="${glyph}"/></svg>`, 256) }));

// 40 cells: the 32-cell design fills the inner 80%, inside the maskable safe zone, so one render serves every purpose
const icon = crossroadsSvg({ w: 40, h: 40 });
for (const [file, size] of [['apple-touch-icon.png', 180], ['icon-192.png', 192], ['icon-512.png', 512]]) writeFileSync(join(out, file), png(icon, size));

const manifest = (file, fields) => writeFileSync(join(out, file), JSON.stringify({
  ...fields, display: 'standalone', background_color: '#9bdcff', theme_color: '#9bdcff',
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
}, null, 2) + '\n');
manifest('manifest.webmanifest', { name: 'WutDo hub', short_name: 'WutDo', start_url: '/' });
manifest('app/manifest.webmanifest', { name: 'WutDo', short_name: 'WutDo', id: '/app/', start_url: '/app/', scope: '/app/' });
console.log('hub icons written');

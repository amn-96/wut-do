// Renders the Android launcher icon (adaptive layers, monochrome, legacy) and splash screens from docs/branding.
// Needs rsvg-convert (brew install librsvg) and ImageMagick. Run: npm run android-icons -w @wutdo/web
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crossroadsSvg } from '../docs/branding/4-pixel-crossroads.mjs';

const res = join(import.meta.dirname, '../packages/web/android/app/src/main/res');
const glyph = readFileSync(join(import.meta.dirname, '../docs/branding/4-pixel-crossroads-glyph.svg'), 'utf8').match(/ d="([^"]+)"/)[1];
const DENSITIES = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

const png = (svg, w, h = w) => execFileSync('rsvg-convert', ['-w', String(w), '-h', String(h)], { input: svg });

// Adaptive layers are 108dp with the outer 18dp per side as bleed: 48 cells puts the 32-cell design in the visible 72dp.
const layers = {
  ic_launcher_background: crossroadsSvg({ w: 48, h: 48, layer: 'background' }),
  ic_launcher_foreground: crossroadsSvg({ w: 48, h: 48, layer: 'foreground' }),
  // themed-icon layer: only alpha is used; the glyph spans 20 of its 24 units, 50dp inside the 66dp safe zone
  ic_launcher_monochrome: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" shape-rendering="crispEdges"><path transform="translate(24 24) scale(2.5)" fill="#fff" d="${glyph}"/></svg>`,
};
const icon = crossroadsSvg();
const round = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><clipPath id="c"><circle cx="256" cy="256" r="256"/></clipPath><g clip-path="url(#c)">${icon}</g></svg>`;

for (const [name, d] of Object.entries(DENSITIES)) {
  const dir = join(res, `mipmap-${name}`);
  for (const [file, svg] of Object.entries(layers)) writeFileSync(join(dir, `${file}.png`), png(svg, 108 * d));
  writeFileSync(join(dir, 'ic_launcher.png'), png(icon, 48 * d));
  writeFileSync(join(dir, 'ic_launcher_round.png'), png(round, 48 * d));
}

// Splash: the scene extended to the screen's shape, design at about half the short side, cells whole pixels so edges stay crisp.
for (const file of readdirSync(res).map((d) => join(res, d, 'splash.png')).filter(existsSync)) {
  const [W, H] = execFileSync('magick', ['identify', '-format', '%w %h', file], { encoding: 'utf8' }).split(' ').map(Number);
  const cell = Math.floor(Math.min(W, H) / 2 / 32);
  const w = Math.ceil(W / cell), h = Math.ceil(H / cell);
  const full = png(crossroadsSvg({ w, h, cell: 1 }), w * cell, h * cell);
  writeFileSync(file, execFileSync('magick', ['png:-', '-gravity', 'center', '-extent', `${W}x${H}`, 'png:-'], { input: full }));
}
console.log('android icons and splash screens written');

// Pixel Crossroads, drawn on a cell grid. The 32x32 design sits centred on any w x h canvas; sky, grass and path extend
// to fill it, so the same scene serves the icon, Android's adaptive-icon layers (48x48: 32 visible, 8 bleed per side)
// and splash screens.
// CLI: node 4-pixel-crossroads.mjs > 4-pixel-crossroads.svg
import { fileURLToPath } from 'node:url';

const D = 32;
const PAL = { sky0: '#6ec6ff', sky: '#9bdcff', cloud: '#ffffff', grass: '#56c26a', grassD: '#3a9a52', path: '#f0c987',
  post: '#9a5f2e', postL: '#c98a4a', wood: '#ffcf5a', woodD: '#e8a83a', ink: '#2b1d3a', fireR: '#ff4a3d', fireO: '#ff9a24', fireY: '#fff07a', log: '#7a4a24' };

/** layer: 'all' | 'background' (scenery) | 'foreground' (signpost and campfire on transparent). */
export function crossroadsSvg({ w = D, h = D, cell = 16, layer = 'all' } = {}) {
  const ox = Math.floor((w - D) / 2), oy = Math.floor((h - D) / 2);
  const bg = Array.from({ length: h }, (_, y) => Array(w).fill(y < oy + 6 ? 'sky0' : 'sky'));
  const fg = Array.from({ length: h }, () => Array(w).fill(null));
  let grid = bg;
  const set = (x, y, c) => { x += ox; y += oy; if (x >= 0 && x < w && y >= 0 && y < h) grid[y][x] = c; };
  const rect = (x0, y0, cw, ch, c) => { for (let y = y0; y < y0 + ch; y++) for (let x = x0; x < x0 + cw; x++) set(x, y, c); };

  rect(-ox, 20, w, h, 'grass');
  // forked path: stem from the bottom edge, splitting left and right toward the horizon
  rect(13, 26, 6, h, 'path');
  for (let i = 0; i < 6; i++) { rect(12 - i * 2, 25 - i, 6, 1, 'path'); rect(14 + i * 2, 25 - i, 6, 1, 'path'); }
  // tufts and clouds repeat every 32 cells so wide canvases aren't bare; odd tiles shift clouds down to break the rhythm
  for (let kx = -Math.ceil(ox / D); kx * D < w - ox; kx++) {
    for (let ky = 0; ky * D < h - oy; ky++) {
      for (const [x, y] of [[3,23],[22,28],[26,26],[11,22],[12,30],[28,30]]) {
        for (const [tx, ty] of [[x, y], [x + 1, y - 1]]) if (bg[ty + oy + ky * D]?.[tx + ox + kx * D] === 'grass') set(tx + kx * D, ty + ky * D, 'grassD');
      }
    }
    for (const [x, y, cw] of [[24,2,5],[23,3,7],[1,4,5],[0,5,7]]) rect(x + kx * D, y + (kx & 1) * 4, cw, 1, 'cloud');
  }

  grid = fg;
  // the post's top curls over like a question mark's hook
  const POST = {
    3: [[12, 18]], 4: [[11, 19]], 5: [[11, 13], [17, 19]], 6: [[17, 19]], 7: [[16, 19]], 8: [[15, 18]],
    ...Object.fromEntries(Array.from({ length: 18 }, (_, i) => [9 + i, [[14, 16]]])),
  };
  const isPost = (x, y) => (POST[y] ?? []).some(([a, b]) => x >= a && x <= b);
  for (let y = 0; y < D; y++) for (let x = 0; x < D; x++) {
    if (isPost(x, y)) set(x, y, isPost(x - 1, y) ? 'post' : 'postL');
    else if ([[1,0],[-1,0],[0,1],[0,-1]].some(([dx, dy]) => isPost(x + dx, y + dy))) set(x, y, 'ink');
  }

  // blank arrow board, 7 rows tall, tip on the `dir` side
  const board = (x0, x1, y0, dir) => {
    const tip = dir < 0 ? x0 : x1;
    rect(x0, y0, x1 - x0 + 1, 7, 'ink');
    for (let k = 1; k <= 3; k++) rect(tip + dir * k, y0 + k, 1, 7 - 2 * k, 'ink');
    rect(x0 + 1, y0 + 1, x1 - x0 - 1, 5, 'wood');
    for (let k = 0; k < 3; k++) rect(tip + dir * k, y0 + k + 1, 1, 5 - 2 * k, 'wood');
    rect(x0 + 1, y0 + 4, x1 - x0 - 1, 2, 'woodD');
    rect(tip, y0 + 4, 1, 1, 'woodD');
  };
  board(4, 13, 9, -1);
  board(17, 26, 18, 1);

  const fire = ['..r..', '.ror.', 'rooor', 'oyyyo', '.oyo.'];
  fire.forEach((row, dy) => [...row].forEach((c, dx) => c !== '.' && set(4 + dx, 25 + dy, { r: 'fireR', o: 'fireO', y: 'fireY' }[c])));
  rect(3, 30, 7, 1, 'log'); set(3, 30, 'ink'); set(9, 30, 'ink');

  let rects = '';
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = layer === 'background' ? bg[y][x] : layer === 'foreground' ? fg[y][x] : fg[y][x] ?? bg[y][x];
    if (c) rects += `<rect x="${x * cell}" y="${y * cell}" width="${cell}" height="${cell}" fill="${PAL[c]}"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w * cell} ${h * cell}" shape-rendering="crispEdges">${rects}</svg>\n`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.stdout.write(crossroadsSvg());

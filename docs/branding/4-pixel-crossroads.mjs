// Generates 4-pixel-crossroads.svg: node 4-pixel-crossroads.mjs > 4-pixel-crossroads.svg
const N = 32, grid = Array.from({ length: N }, () => Array(N).fill('sky'));
const set = (x, y, c) => { if (x >= 0 && x < N && y >= 0 && y < N) grid[y][x] = c; };
const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c); };

for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (y < 6) grid[y][x] = 'sky0';
rect(0, 21, N, 11, 'grass');
for (const [x, y] of [[3,24],[8,28],[25,23],[28,29],[5,30],[21,30],[11,23]]) { set(x, y, 'grassD'); set(x + 1, y - 1, 'grassD'); }
for (const [x, y, w] of [[22,2,6],[21,3,8],[3,15,5],[2,16,7]]) rect(x, y, w, 1, 'cloud');

// forked path: stem from the bottom, splitting left and right at the horizon
rect(13, 26, 6, 6, 'path');
for (let i = 0; i < 6; i++) { rect(12 - i * 2, 25 - i, 6, 1, 'path'); rect(14 + i * 2, 25 - i, 6, 1, 'path'); }

rect(15, 3, 2, 25, 'post'); rect(15, 3, 1, 25, 'postL');

const FONT = {
  W: ['1...1','1...1','1.1.1','1.1.1','.1.1.'], U: ['1.1','1.1','1.1','1.1','111'],
  T: ['111','.1.','.1.','.1.','.1.'], D: ['11.','1.1','1.1','1.1','11.'], O: ['111','1.1','1.1','1.1','111'],
  '!': ['1','1','1','.','1'],
};
const text = (s, x, y) => { for (const ch of s) { FONT[ch].forEach((row, dy) => [...row].forEach((b, dx) => b === '1' && set(x + dx, y + dy, 'ink'))); x += FONT[ch][0].length + 1; } };

// board: body from x0..x1, arrow tip on `dir` side; 7 rows tall
function board(x0, x1, y0, dir) {
  const tip = dir < 0 ? x0 : x1;
  for (let k = 0; k <= 4; k++) rect(tip + dir * k, y0 + k, 1, 9 - 2 * k, 'ink');
  for (let k = 0; k < 4; k++) rect(tip + dir * k, y0 + k + 1, 1, 7 - 2 * k, 'wood');
  rect(x0, y0, x1 - x0 + 1, 9, 'ink');
  rect(x0 + 1, y0 + 1, x1 - x0 - 1, 7, 'wood');
  rect(x0 + 1, y0 + 7, x1 - x0 - 1, 1, 'woodD');
  for (let k = 0; k < 4; k++) rect(tip + dir * k, y0 + k + 1, 1, 7 - 2 * k, 'wood');
  rect(tip + dir * 3, y0 + 4, 1, 1, 'wood');
}
board(5, 23, 4, -1); text('WUT', 8, 6);
board(10, 23, 15, 1); text('DO!', 13, 17);

// campfire bottom-right
const fire = ['..r..','.ror.','rooor','oyyyo','.oyo.'];
fire.forEach((row, dy) => [...row].forEach((c, dx) => c !== '.' && set(25 + dx, 24 + dy, { r: 'fireR', o: 'fireO', y: 'fireY' }[c])));
rect(24, 29, 7, 1, "log"); set(24, 29, "ink"); set(30, 29, "ink");

const PAL = { sky0: '#6ec6ff', sky: '#9bdcff', cloud: '#ffffff', grass: '#56c26a', grassD: '#3a9a52', path: '#f0c987',
  post: '#9a5f2e', postL: '#b97a3e', wood: '#ffcf5a', woodD: '#e8a83a', ink: '#2b1d3a', fireR: '#ff4a3d', fireO: '#ff9a24', fireY: '#fff07a', log: '#7a4a24' };
const S = 512 / N;
let rects = '';
grid.forEach((row, y) => row.forEach((c, x) => { rects += `<rect x="${x * S}" y="${y * S}" width="${S}" height="${S}" fill="${PAL[c]}"/>`; }));
process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" shape-rendering="crispEdges">${rects}</svg>\n`);

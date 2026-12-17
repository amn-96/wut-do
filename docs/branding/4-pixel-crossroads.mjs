// Generates 4-pixel-crossroads.svg: node 4-pixel-crossroads.mjs > 4-pixel-crossroads.svg
const N = 32, grid = Array.from({ length: N }, (_, y) => Array(N).fill(y < 6 ? 'sky0' : 'sky'));
const set = (x, y, c) => { if (x >= 0 && x < N && y >= 0 && y < N) grid[y][x] = c; };
const rect = (x0, y0, w, h, c) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) set(x, y, c); };

rect(0, 20, N, 12, 'grass');
for (const [x, y] of [[3,23],[8,28],[26,22],[11,22],[5,30],[21,30]]) { set(x, y, 'grassD'); set(x + 1, y - 1, 'grassD'); }
for (const [x, y, w] of [[24,2,5],[23,3,7],[1,8,5],[0,9,7]]) rect(x, y, w, 1, 'cloud');

// forked path: stem from the bottom, splitting left and right toward the horizon
rect(13, 26, 6, 6, 'path');
for (let i = 0; i < 6; i++) { rect(12 - i * 2, 25 - i, 6, 1, 'path'); rect(14 + i * 2, 25 - i, 6, 1, 'path'); }

// the signpost is a blocky question mark; its dot is the post's footing in the path
const POST = {
  2: [[12, 19]], 3: [[11, 20]], 4: [[10, 12], [19, 21]], 5: [[10, 12], [19, 21]], 6: [[10, 12], [19, 21]],
  7: [[19, 21]], 8: [[18, 21]], 9: [[17, 20]], 10: [[15, 19]], 11: [[14, 18]],
  ...Object.fromEntries([12, 13, 14, 15, 16, 17, 18, 19].map(y => [y, [[14, 16]]])),
  24: [[14, 16]], 25: [[14, 16]], 26: [[14, 16]],
};
const isPost = (x, y) => (POST[y] ?? []).some(([a, b]) => x >= a && x <= b);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
  if (isPost(x, y)) set(x, y, isPost(x - 1, y) ? 'post' : 'postL');
  else if ([[1,0],[-1,0],[0,1],[0,-1]].some(([dx, dy]) => isPost(x + dx, y + dy))) set(x, y, 'ink');
}

// blank arrow board, 7 rows tall, tip on the `dir` side
function board(x0, x1, y0, dir) {
  const tip = dir < 0 ? x0 : x1;
  rect(x0, y0, x1 - x0 + 1, 7, 'ink');
  for (let k = 1; k <= 3; k++) rect(tip + dir * k, y0 + k, 1, 7 - 2 * k, 'ink');
  rect(x0 + 1, y0 + 1, x1 - x0 - 1, 5, 'wood');
  for (let k = 0; k < 3; k++) rect(tip + dir * k, y0 + k + 1, 1, 5 - 2 * k, 'wood');
  rect(x0 + 1, y0 + 4, x1 - x0 - 1, 2, 'woodD');
  rect(tip, y0 + 4, 1, 1, 'woodD');
}
board(4, 13, 12, -1);
board(17, 26, 15, 1);

const fire = ['..r..', '.ror.', 'rooor', 'oyyyo', '.oyo.'];
fire.forEach((row, dy) => [...row].forEach((c, dx) => c !== '.' && set(25 + dx, 24 + dy, { r: 'fireR', o: 'fireO', y: 'fireY' }[c])));
rect(24, 29, 7, 1, 'log'); set(24, 29, 'ink'); set(30, 29, 'ink');

const PAL = { sky0: '#6ec6ff', sky: '#9bdcff', cloud: '#ffffff', grass: '#56c26a', grassD: '#3a9a52', path: '#f0c987',
  post: '#9a5f2e', postL: '#c98a4a', wood: '#ffcf5a', woodD: '#e8a83a', ink: '#2b1d3a', fireR: '#ff4a3d', fireO: '#ff9a24', fireY: '#fff07a', log: '#7a4a24' };
const S = 512 / N;
let rects = '';
grid.forEach((row, y) => row.forEach((c, x) => { rects += `<rect x="${x * S}" y="${y * S}" width="${S}" height="${S}" fill="${PAL[c]}"/>`; }));
process.stdout.write(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" shape-rendering="crispEdges">${rects}</svg>\n`);

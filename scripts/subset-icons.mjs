// Builds src/icons.woff2: the Material Symbols font cut down to the icon names used in src/ (string literals on `<Icon` or `icon:`/`icon=` lines), including the hub page in src/hub/.
// Ligatures need their letters in the subset, so HarfBuzz also keeps every other icon spelled with those letters; that is most of the size.
// The full font is 5.4MB; the subset is pinned to the one weight/size the UI uses (see `.material-symbols-rounded` in styles.css).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import subsetFont from 'subset-font';

const fontDir = join(import.meta.dirname, '../node_modules/material-symbols');
const src = join(import.meta.dirname, '../packages/web/src');
const used = new Set(
  [...readdirSync(src), ...readdirSync(join(src, 'hub')).map((f) => join('hub', f))].filter((f) => /\.tsx?$/.test(f))
    .flatMap((f) => readFileSync(join(src, f), 'utf8').split('\n').filter((line) => /<Icon|\bicon[:=]/.test(line)))
    .flatMap((line) => [...line.matchAll(/['"]([a-z][a-z0-9_]*)['"]/g)].map((m) => m[1])),
);
const font = await subsetFont(readFileSync(join(fontDir, 'material-symbols-rounded.woff2')), [...used].join(' '), {
  targetFormat: 'woff2',
  variationAxes: { wght: 400, FILL: 0, GRAD: 0, opsz: 24 },
});
writeFileSync(join(src, 'icons.woff2'), font);
console.log(`icons.woff2: ${[...used].join(' ')} (${used.size}, ${(font.length / 1024).toFixed(1)} KB)`);

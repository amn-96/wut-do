#!/usr/bin/env node
// Side-by-side of perf.mjs results.   node tools/perf/compare.mjs baseline after t1 [--metrics janky,p95,longTaskMaxMs]
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const argv = process.argv.slice(2);
const at = argv.indexOf('--metrics');
const metrics = (at >= 0 ? argv[at + 1] : 'janky,p95,longTaskMaxMs').split(',');
const labels = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--metrics');
const dir = join(dirname(fileURLToPath(import.meta.url)), 'results');
const runs = labels.map((label) => JSON.parse(readFileSync(join(dir, `${label}.json`), 'utf8')));

console.log(`cold start median ms: ${labels.map((l, i) => `${l}=${runs[i].coldMedianMs}`).join('  ')}`);
for (const rate of Object.keys(runs[0].throttle)) {
  console.log(`\ncpu x${rate}\nscenario\t${metrics.flatMap((m) => labels.map((l) => `${m}:${l}`)).join('\t')}`);
  for (const name of Object.keys(runs.at(-1).throttle[rate].scenarios)) {
    const cells = metrics.flatMap((m) => runs.map((run) => run.throttle[rate]?.scenarios[name]?.[m] ?? '-'));
    console.log([name, ...cells].join('\t'));
  }
}

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeAtomic } from './atomic.js';
import type { Config } from './config.js';

/** Integer range [min, max] of each tunable that takes effect without a restart. */
const RANGES = {
  cachePageTtlHours: [0, 87_600],
  cacheImageTtlHours: [0, 87_600],
  browserImageConcurrency: [1, 16],
  browserIdleMs: [1_000, 86_400_000],
  ratePerMin: [1, 1_000_000],
  rateBurst: [1, 1_000_000],
} as const;

type Tunables = Record<keyof typeof RANGES, number>;
const names = Object.keys(RANGES) as Array<keyof Tunables>;

/** Overrides in `<dataDir>/settings.json` win over env; they are applied onto `config`, which the rest of the hub reads on every use. */
export function createSettings(config: Config) {
  const file = join(config.dataDir, 'settings.json');
  const overrides: Partial<Tunables> = (() => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } })();
  Object.assign(config, overrides);

  const current = () => Object.fromEntries(names.map((name) => [name, config[name]])) as Tunables;

  /** Returns the validation error, or undefined once the patch is applied and saved. */
  async function update(patch: unknown) {
    if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return 'body must be a JSON object';
    const entries = Object.entries(patch);
    for (const [name, value] of entries) {
      const range = RANGES[name as keyof Tunables];
      if (!range) return `unknown setting: ${name}`;
      if (!Number.isInteger(value) || (value as number) < range[0] || (value as number) > range[1]) return `${name} must be an integer from ${range[0]} to ${range[1]}`;
    }
    Object.assign(overrides, patch);
    Object.assign(config, patch);
    await writeAtomic(file, JSON.stringify(overrides, null, 2));
    return undefined;
  }

  return { current, update };
}

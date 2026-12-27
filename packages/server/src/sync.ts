import { createHash, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { SyncInfo, SyncPackage, SyncPatch } from '@wutdo/core';
import { writeAtomic } from './atomic.js';

/** One reading-state package per guide, shared by every device and the web reader, one JSON file each. The hub never reads `state`. */
export function createSync(dir: string, now = Date.now) {
  const files = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.json')) : [];
  const packages = new Map(files.map((name) => JSON.parse(readFileSync(join(dir, name), 'utf8')) as SyncPackage).map((pkg) => [pkg.key, pkg]));
  let writing: Promise<unknown> = Promise.resolve();

  /** The new package, or `current` when the caller's `baseRev` or version is behind it. */
  async function apply(patch: SyncPatch, updatedBy: string): Promise<{ saved: SyncInfo } | { current?: SyncPackage }> {
    const current = packages.get(patch.key);
    if (current?.rev !== patch.baseRev || (current && current.version > patch.version)) return { current };
    const info: SyncInfo = { key: patch.key, id: current?.id ?? randomUUID(), rev: randomUUID(), updatedAt: now(), updatedBy };
    const pkg: SyncPackage = { format: 'wutdo-sync', version: patch.version, ref: patch.ref, ...info, state: { ...current?.state, ...patch.state } as SyncPackage['state'] };
    await writeAtomic(join(dir, `${createHash('sha256').update(patch.key).digest('hex')}.json`), JSON.stringify(pkg));
    packages.set(pkg.key, pkg);
    return { saved: info };
  }

  return {
    list: (): SyncInfo[] => [...packages.values()].map(({ key, id, rev, updatedAt, updatedBy }) => ({ key, id, rev, updatedAt, updatedBy })),
    get: (key: string) => packages.get(key),
    /** One at a time, so of two devices writing at once the second sees the first's change. */
    patch(patch: SyncPatch, updatedBy: string) {
      const job = writing.then(() => apply(patch, updatedBy));
      writing = job.catch(() => {});
      return job;
    },
  };
}

import { createHash } from 'node:crypto';
import { readFile, readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { writeAtomic } from './atomic.js';

/** Everything /proxy needs to reproduce an upstream answer. */
export interface CachedResponse { status: number; type: string; finalUrl?: string; body: Buffer }
interface Meta { status: number; type: string; finalUrl?: string; storedAt: number }

export const cacheKey = (url: string, bytes: boolean) => createHash('sha256').update(`${url}\n${bytes ? 1 : 0}`).digest('hex');

/**
 * Raw upstream responses on disk: `<key>.json` (metadata) and `<key>.body`. The metadata is written last, so an entry without it does
 * not exist. Files are renamed into place because a stale entry is rewritten while hits may still be reading it.
 */
export function createCache(dir: string) {
  const metaPath = (key: string) => join(dir, `${key}.json`);
  const bodyPath = (key: string) => join(dir, `${key}.body`);

  async function read(key: string): Promise<{ response: CachedResponse; storedAt: number } | undefined> {
    const meta: Meta | undefined = await readFile(metaPath(key), 'utf8').then(JSON.parse, () => undefined);
    if (!meta) return undefined;
    const { storedAt, ...head } = meta;
    return { response: { ...head, body: await readFile(bodyPath(key)) }, storedAt };
  }

  async function write(key: string, response: CachedResponse) {
    const { body, ...head } = response;
    await writeAtomic(bodyPath(key), body);
    await writeAtomic(metaPath(key), JSON.stringify({ ...head, storedAt: Date.now() } satisfies Meta));
  }

  async function stats() {
    const files = await readdir(dir).catch(() => [] as string[]);
    const sizes = await Promise.all(files.filter((file) => file.endsWith('.body')).map(async (file) => (await stat(join(dir, file))).size));
    return { entries: files.filter((file) => file.endsWith('.json')).length, bytes: sizes.reduce((sum, size) => sum + size, 0) };
  }

  /** The addresses of the cached pages, for finding what they list. */
  async function addresses(): Promise<string[]> {
    const files = await readdir(dir).catch(() => [] as string[]);
    const found: string[] = [];
    for (const file of files.filter((name) => name.endsWith('.json'))) {
      const meta: Meta = JSON.parse(await readFile(join(dir, file), 'utf8'));
      if (meta.finalUrl && !meta.type.startsWith('image/')) found.push(meta.finalUrl);
    }
    return found;
  }

  const purge = () => rm(dir, { recursive: true, force: true });

  return { read, write, stats, addresses, purge };
}

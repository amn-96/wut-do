import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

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
    await mkdir(dir, { recursive: true });
    const put = async (path: string, contents: string | Buffer) => { await writeFile(`${path}.part`, contents); await rename(`${path}.part`, path); };
    await put(bodyPath(key), body);
    await put(metaPath(key), JSON.stringify({ ...head, storedAt: Date.now() } satisfies Meta));
  }

  async function stats() {
    const files = await readdir(dir).catch(() => [] as string[]);
    const sizes = await Promise.all(files.filter((file) => file.endsWith('.body')).map(async (file) => (await stat(join(dir, file))).size));
    return { entries: files.filter((file) => file.endsWith('.json')).length, bytes: sizes.reduce((sum, size) => sum + size, 0) };
  }

  const purge = () => rm(dir, { recursive: true, force: true });

  return { read, write, stats, purge };
}

import { createHash } from 'node:crypto';
import { mkdir, open, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { GuideRef } from '@wutdo/core';

/** What the list shows for one archive; `bytes` is the compressed size and the unit chunks are cut from. */
export interface ArchiveInfo { key: string; ref: GuideRef; bytes: number; uploadedAt: number; parser?: string }

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const GZIP_MAGIC = [0x1f, 0x8b];

/**
 * Finished guides, uploaded by devices or written by precache, one gzip file per guide (`<hash>.gz`) with its listing entry beside it
 * (`<hash>.json`, written last, so a file without one does not exist). Stored and served as-is; only devices unpack them.
 */
export function createArchives(dir: string, now = Date.now) {
  const gzPath = (key: string) => join(dir, `${hash(key)}.gz`);
  const infoPath = (key: string) => join(dir, `${hash(key)}.json`);

  async function put(ref: GuideRef, body: Buffer, parser?: string): Promise<ArchiveInfo | undefined> {
    if (body[0] !== GZIP_MAGIC[0] || body[1] !== GZIP_MAGIC[1]) return undefined;
    const key = `${ref.provider}:${ref.id}`;
    await mkdir(dir, { recursive: true });
    await writeFile(`${gzPath(key)}.part`, body);
    await rename(`${gzPath(key)}.part`, gzPath(key));
    const info: ArchiveInfo = { key, ref, bytes: body.length, uploadedAt: now(), parser };
    await writeFile(`${infoPath(key)}.part`, JSON.stringify(info));
    await rename(`${infoPath(key)}.part`, infoPath(key));
    return info;
  }

  const info = (key: string): Promise<ArchiveInfo | undefined> => readFile(infoPath(key), 'utf8').then(JSON.parse, () => undefined);

  async function list(): Promise<ArchiveInfo[]> {
    const files = await readdir(dir).catch(() => [] as string[]);
    const infos = await Promise.all(files.filter((file) => file.endsWith('.json')).map((file) => readFile(join(dir, file), 'utf8').then(JSON.parse)));
    return infos.sort((a, b) => b.uploadedAt - a.uploadedAt);
  }

  async function chunk(key: string, start: number, end: number): Promise<Buffer> {
    const file = await open(gzPath(key));
    try {
      const out = Buffer.alloc(end - start);
      await file.read(out, 0, out.length, start);
      return out;
    } finally {
      await file.close();
    }
  }

  /** False when there is no such archive. The listing entry goes first, as a file without one does not exist. */
  async function remove(key: string): Promise<boolean> {
    if (!(await info(key))) return false;
    await rm(infoPath(key));
    await rm(gzPath(key));
    return true;
  }

  return { put, info, list, chunk, remove };
}

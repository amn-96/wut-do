import { DEFAULT_ASSET_LIMITS, PARSER_STAMPS, type GuideProgress, type GuideRef, type SavedAsset, createProviders, fetchGuideWithImages, imageUrls, packArchive } from '@wutdo/core';
import sharp from 'sharp';
import type { createArchives } from './archives.js';
import type { Emit, createUpstream } from './upstream.js';

export interface PrecacheJob {
  id: number;
  ref: GuideRef;
  /** Asked for with `wh`: no site is contacted, and a page that is not cached fails the job. Otherwise what is missing is fetched. */
  cacheOnly: boolean;
  /** Who asked: the device's name, "wh", or "Hub" for startup and parser-stamp builds. */
  source: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  phase?: 'pages' | 'images';
  done: number;
  total: number;
  pages: number;
  images: number;
  /** Image URLs that could not be fetched. */
  failed: string[];
  error?: string;
}

const recompress = async ({ bytes }: SavedAsset): Promise<SavedAsset> => ({ type: 'image/webp', bytes: await sharp(bytes).webp({ quality: 85 }).toBuffer() });

/**
 * Builds guide archives from the hub's cache, up to `workers` guides at a time, in queue order, for devices to download. Jobs are kept
 * in memory since start.
 */
export function createPrecache(upstream: ReturnType<typeof createUpstream>, archives: ReturnType<typeof createArchives>, concurrency: () => number, emit: Emit, workers = 1) {
  const jobs: PrecacheJob[] = [];
  let running = 0;

  /** Parses a guide and collects its images without saving it. */
  async function read(ref: GuideRef, cacheOnly: boolean, onProgress?: GuideProgress) {
    let missed: string | undefined;
    const http = cacheOnly ? upstream.cacheOnly((url, bytes) => { if (!bytes) missed ??= url; }) : upstream.gapHttp;
    const provider = createProviders(http, cacheOnly ? { pageDelayMs: 0 } : {}).find((known) => known.id === ref.provider)!;
    const guide = await fetchGuideWithImages(provider, ref, http, { ...DEFAULT_ASSET_LIMITS, concurrency: concurrency(), recompress }, onProgress);
    // A provider may have carried on without the page.
    if (missed) throw new Error(`Not cached: ${missed}`);
    return guide;
  }

  async function run(job: PrecacheJob) {
    const { ref } = job;
    job.status = 'running';
    emit('precache.start', { provider: ref.provider, title: ref.title });
    try {
      const { content: guide, failed } = await read(ref, job.cacheOnly, (done, total, phase) => Object.assign(job, { done, total, phase }));
      job.pages = guide.kind === 'pages' ? guide.pages.length : 1;
      await archives.put(ref, Buffer.from(await packArchive(ref, guide)), PARSER_STAMPS[ref.provider]);
      Object.assign(job, { failed, images: imageUrls(guide).length - failed.length, status: 'done' });
    } catch (e) {
      Object.assign(job, { status: 'failed', error: (e as Error).message });
    }
    emit('precache.done', { provider: ref.provider, title: ref.title, pages: job.pages, images: job.images, failed: job.failed.length, error: job.error });
  }

  function enqueue(ref: GuideRef, source: string, cacheOnly = false) {
    const pending = jobs.find((job) => job.ref.provider === ref.provider && job.ref.id === ref.id && (job.status === 'queued' || job.status === 'running'));
    if (pending) return pending;
    const job: PrecacheJob = { id: jobs.length + 1, ref, cacheOnly, source, status: 'queued', done: 0, total: 0, pages: 0, images: 0, failed: [] };
    jobs.push(job);
    pump();
    return job;
  }

  function pump() {
    for (let job = jobs.find((known) => known.status === 'queued'); job && running < workers; job = jobs.find((known) => known.status === 'queued')) {
      running++;
      void run(job).finally(() => { running--; pump(); });
    }
  }

  return { enqueue, read, list: () => jobs };
}

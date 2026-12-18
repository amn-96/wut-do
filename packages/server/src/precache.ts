import { DEFAULT_ASSET_LIMITS, PARSER_STAMPS, type GuideRef, type ByteHttpClient, createProviders, fetchGuideWithImages, imageUrls, packArchive } from '@wutdo/core';
import type { createArchives } from './archives.js';
import type { Emit } from './upstream.js';

export interface PrecacheJob {
  id: number;
  ref: GuideRef;
  /** A device fetched the guide through the proxy: use cached copies however old, and fetch only what is missing. */
  fillGaps: boolean;
  /** Who asked: the device's name, or "Hub" for pre-cache and parser-stamp rebuilds. */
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

/**
 * Fetches guides and their images through the hub's cache, up to `workers` guides at a time, in queue order, and saves each finished guide as an archive
 * for devices to download. Jobs are kept in memory since start.
 */
export function createPrecache(clients: { live: ByteHttpClient; gaps: ByteHttpClient }, archives: ReturnType<typeof createArchives>, concurrency: () => number, emit: Emit, workers = 1) {
  const sources = { live: { http: clients.live, providers: createProviders(clients.live) }, gaps: { http: clients.gaps, providers: createProviders(clients.gaps) } };
  const jobs: PrecacheJob[] = [];
  let running = 0;

  async function run(job: PrecacheJob) {
    const { ref } = job;
    const { http, providers } = job.fillGaps ? sources.gaps : sources.live;
    job.status = 'running';
    emit('precache.start', { provider: ref.provider, title: ref.title });
    try {
      const provider = providers.find((known) => known.id === ref.provider)!;
      const { content: guide, failed } = await fetchGuideWithImages(provider, ref, http, { ...DEFAULT_ASSET_LIMITS, concurrency: concurrency() }, (done, total, phase) => Object.assign(job, { done, total, phase }));
      job.pages = guide.kind === 'pages' ? guide.pages.length : 1;
      await archives.put(ref, Buffer.from(await packArchive(ref, guide)), PARSER_STAMPS[ref.provider]);
      Object.assign(job, { failed, images: imageUrls(guide).length - failed.length, status: 'done' });
    } catch (e) {
      Object.assign(job, { status: 'failed', error: (e as Error).message });
    }
    emit('precache.done', { provider: ref.provider, title: ref.title, pages: job.pages, images: job.images, failed: job.failed.length, error: job.error });
  }

  function enqueue(ref: GuideRef, source: string, fillGaps = false) {
    const pending = jobs.find((job) => job.ref.provider === ref.provider && job.ref.id === ref.id && (job.status === 'queued' || job.status === 'running'));
    if (pending) return pending;
    const job: PrecacheJob = { id: jobs.length + 1, ref, fillGaps, source, status: 'queued', done: 0, total: 0, pages: 0, images: 0, failed: [] };
    jobs.push(job);
    pump();
    return job;
  }

  /**
   * Starts queued jobs in order up to `workers`. Gap-fill jobs read the cache and fetch only what was never stored, so they may overlap;
   * a fresh pre-cache scrapes the site and runs only while no other fresh one does (plain-fetch hosts have no per-host limit).
   */
  function pump() {
    const startable = (job: PrecacheJob) => job.status === 'queued' && (job.fillGaps || !jobs.some((other) => !other.fillGaps && other.status === 'running'));
    for (let job = jobs.find(startable); job && running < workers; job = jobs.find(startable)) {
      running++;
      void run(job).finally(() => { running--; pump(); });
    }
  }

  return { enqueue, list: () => jobs };
}

import { DEFAULT_ASSET_LIMITS, PARSER_STAMPS, type GuideRef, type ByteHttpClient, createProviders, fetchAssets, imageUrls, packArchive, sizeImages } from '@wutdo/core';
import type { createArchives } from './archives.js';
import type { Emit } from './upstream.js';

export interface PrecacheJob {
  id: number;
  ref: GuideRef;
  /** A device fetched the guide through the proxy: build the archive from the cache alone, never asking the site. */
  cachedOnly: boolean;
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
 * Fetches guides and their images through the hub's cache, one guide at a time, in order, and saves each finished guide as an archive
 * for devices to download. Jobs are kept in memory since start.
 */
export function createPrecache(clients: { live: ByteHttpClient; cached: ByteHttpClient }, archives: ReturnType<typeof createArchives>, concurrency: () => number, emit: Emit) {
  const sources = { live: { http: clients.live, providers: createProviders(clients.live) }, cached: { http: clients.cached, providers: createProviders(clients.cached) } };
  const jobs: PrecacheJob[] = [];
  let tail: Promise<void> = Promise.resolve();

  async function run(job: PrecacheJob) {
    const { ref } = job;
    const { http, providers } = job.cachedOnly ? sources.cached : sources.live;
    job.status = 'running';
    emit('precache.start', { provider: ref.provider, title: ref.title });
    try {
      const guide = await providers.find((provider) => provider.id === ref.provider)!.fetchGuide(ref, { onProgress: (done, total, phase) => Object.assign(job, { done, total, phase }) });
      job.pages = guide.kind === 'pages' ? guide.pages.length : 1;
      const urls = imageUrls(guide);
      Object.assign(job, { phase: 'images', done: 0, total: urls.length });
      const { assets, failed } = await fetchAssets(http, urls, { ...DEFAULT_ASSET_LIMITS, concurrency: concurrency() }, (done, total) => Object.assign(job, { done, total }));
      if (urls.length) { guide.assets = assets; sizeImages(guide); }
      await archives.put(ref, Buffer.from(await packArchive(ref, guide)), PARSER_STAMPS[ref.provider]);
      Object.assign(job, { failed, images: urls.length - failed.length, status: 'done' });
    } catch (e) {
      Object.assign(job, { status: 'failed', error: (e as Error).message });
    }
    emit('precache.done', { provider: ref.provider, title: ref.title, pages: job.pages, images: job.images, failed: job.failed.length, error: job.error });
  }

  function enqueue(ref: GuideRef, cachedOnly = false) {
    const pending = jobs.find((job) => job.ref.provider === ref.provider && job.ref.id === ref.id && (job.status === 'queued' || job.status === 'running'));
    if (pending) return pending;
    const job: PrecacheJob = { id: jobs.length + 1, ref, cachedOnly, status: 'queued', done: 0, total: 0, pages: 0, images: 0, failed: [] };
    jobs.push(job);
    tail = tail.then(() => run(job));
    return job;
  }

  return { enqueue, list: () => jobs };
}

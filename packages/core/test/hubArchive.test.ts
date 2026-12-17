import { describe, expect, it } from 'vitest';
import { ContentService, type GuideContent, type GuideProvider, type GuideRef, type HubArchiveInfo, type HubArchiveSource, HubError, guideKey, packArchive, unpackArchive } from '../src';

const ref: GuideRef = { provider: 'neoseeker', id: '1', gameId: 'g', gameTitle: 'Game', title: 'Walkthrough', format: 'html', url: 'https://x/g/faqs/1' };
const guide: GuideContent = { kind: 'pages', pages: [{ title: 'One', url: 'https://x/1', html: '<p>one</p>' }, { title: 'Two', url: 'https://x/2', html: '<p>two</p>' }], assets: { 'https://x/a.png': { type: 'image/png', bytes: new Uint8Array([1, 2, 3]) } } };

function scraper() {
  const calls = { fetch: 0 };
  const provider: GuideProvider = { id: 'neoseeker', name: 'Fake', searchGames: async () => [], listGuides: async () => [ref], fetchGuide: async () => { calls.fetch++; return { kind: 'pages', pages: [{ title: 'Scraped', url: 'u', html: '' }] }; } };
  return { provider, calls };
}

/** A hub in memory that cuts its download into 4-byte chunks. */
function fakeHub(online = true) {
  const files = new Map<string, { info: HubArchiveInfo; gz: Uint8Array<ArrayBuffer> }>();
  const down = (): never => { throw new HubError('timed out'); };
  const hub: HubArchiveSource = {
    list: async () => (online ? [...files.values()].map((f) => f.info) : down()),
    info: async (key) => (online ? files.get(key)?.info : down()),
    async download(info, onProgress) {
      const { gz } = files.get(info.key)!;
      for (let at = 4; at < gz.length + 4; at += 4) onProgress(Math.min(at, gz.length), gz.length);
      return gz;
    },
    async upload(r, gz) { files.set(guideKey(r), { info: { key: guideKey(r), ref: r, bytes: gz.length, uploadedAt: 1 }, gz }); },
  };
  return { hub, files };
}

describe('guide archives', () => {
  it('round-trips a guide with its images and reports progress through the unpack', async () => {
    const gz = await packArchive(ref, guide);
    const steps: number[] = [];
    const archive = await unpackArchive(gz, (done) => steps.push(done));
    expect(archive.ref).toEqual(ref);
    expect(archive.content).toEqual(guide);
    expect(steps.at(-1)).toBe(gz.length);
  });

  it('rejects something that is not a guide archive', async () => {
    const gz = new Uint8Array(await new Response(new Blob(['{"format":"nope"}']).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    await expect(unpackArchive(gz)).rejects.toThrow('Not a WutDo guide archive');
  });
});

describe('downloading through the hub', () => {
  it('one device uploads its saved guide, another gets it without scraping, with hub phases in order', async () => {
    const { hub } = fakeHub();
    const mine = scraper();
    const first = new ContentService([mine.provider], undefined, { hub });
    await first.getGuide(ref);
    await first.uploadToHub(guideKey(ref));

    const theirs = scraper();
    const second = new ContentService([theirs.provider], undefined, { hub, hubFoundHoldMs: 0 });
    expect(await second.hubGuides()).toEqual([ref]);
    const phases: string[] = [];
    await second.getGuide(ref, { onProgress: (_d, _t, phase) => { if (phase && phases.at(-1) !== phase) phases.push(phase); } });
    expect(phases).toEqual(['hub-found', 'hub-download', 'hub-unpack']);
    expect(theirs.calls.fetch).toBe(0);
    expect(await second.isSaved(ref)).toBe(true);
    expect(await second.hubGuides()).toEqual([]);
  });

  it('scrapes when the hub has no archive, and skips the hub on refresh', async () => {
    const { hub, files } = fakeHub();
    const { provider, calls } = scraper();
    const svc = new ContentService([provider], undefined, { hub, hubFoundHoldMs: 0 });
    await svc.getGuide(ref);
    expect(calls.fetch).toBe(1);
    await hub.upload(ref, await packArchive(ref, guide));
    expect(files.size).toBe(1);
    await svc.getGuide(ref, { refresh: true });
    expect(calls.fetch).toBe(2);
  });

  it('asks before scraping when the hub is unreachable: yes scrapes, no ends quietly', async () => {
    const asked: string[] = [];
    for (const answer of [true, false]) {
      const { provider, calls } = scraper();
      const svc = new ContentService([provider], undefined, { hub: fakeHub(false).hub, confirmHubFallback: async (reason) => { asked.push(reason); return answer; } });
      await svc.enqueue(ref);
      expect(calls.fetch).toBe(answer ? 1 : 0);
      expect(svc.downloads().failed).toEqual([]);
    }
    expect(asked).toEqual(['timed out', 'timed out']);
  });
});

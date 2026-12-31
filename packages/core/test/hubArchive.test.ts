import { describe, expect, it } from 'vitest';
import { ContentService, type GuideContent, type GuideProvider, type GuideRef, type HubArchiveInfo, type HubArchiveSource, HubError, type HubList, MemoryRecordStore, PARSER_STAMPS, guideKey, packArchive, unpackArchive } from '../src';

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
  const builds: string[] = [];
  const down = (): never => { throw new HubError('timed out'); };
  const hub: HubArchiveSource = {
    base: 'https://hub.test',
    list: async () => (online ? [...files.values()].map((f) => f.info) : down()),
    info: async (key) => (online ? files.get(key)?.info : down()),
    async download(info, onProgress) {
      const { gz } = files.get(info.key)!;
      for (let at = 4; at < gz.length + 4; at += 4) onProgress(Math.min(at, gz.length), gz.length);
      return gz;
    },
    async upload(r, gz, parser) { files.set(guideKey(r), { info: { key: guideKey(r), ref: r, bytes: gz.length, uploadedAt: 1, parser }, gz }); },
    build: async (r) => { builds.push(guideKey(r)); },
  };
  return { hub, files, builds };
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

  it('keeps images as bytes when the hub packs them as Node Buffers', async () => {
    const built: GuideContent = { ...guide, assets: { 'https://x/a.png': { type: 'image/png', bytes: Buffer.from([1, 2, 3]) } } };
    const archive = await unpackArchive(await packArchive(ref, built));
    expect(archive.content.assets?.['https://x/a.png']?.bytes).toEqual(new Uint8Array([1, 2, 3]));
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
    const second = new ContentService([theirs.provider], undefined, { hub, hubFirst: true, hubFoundHoldMs: 0 });
    expect(await second.hubGuides()).toEqual({ notSaved: [ref], saved: new Set(), otherParser: 0 });
    const phases: string[] = [];
    await second.getGuide(ref, { onProgress: (_d, _t, phase) => { if (phase && phases.at(-1) !== phase) phases.push(phase); } });
    expect(phases).toEqual(['hub-found', 'hub-download', 'hub-unpack']);
    expect(theirs.calls.fetch).toBe(0);
    expect(await second.isSaved(ref)).toBe(true);
    expect(await second.hubGuides()).toEqual({ notSaved: [], saved: new Set([guideKey(ref)]), otherParser: 0 });
  });

  it('replaces a saved copy with the hub archive without scraping', async () => {
    const { hub } = fakeHub();
    const mine = scraper();
    const svc = new ContentService([mine.provider], undefined, { hub, hubFirst: true, hubFoundHoldMs: 0 });
    await svc.getGuide({ ...ref, id: '2', gameId: 'other' });
    await svc.getGuide(ref, { libraryKey: 'neoseeker:other' });
    await hub.upload(ref, await packArchive(ref, guide), PARSER_STAMPS[ref.provider]);
    await svc.enqueue(ref, { refresh: true, fromHub: true });
    expect((await svc.libraryGames()).map((game) => game.key)).toEqual(['neoseeker:other']);
    expect(await svc.getGuide(ref)).toEqual(guide);
    expect(mine.calls.fetch).toBe(2);
  });

  it('keeps the hub list to show while the hub is out of reach, without archives this app version cannot read', async () => {
    const { hub } = fakeHub();
    const hubLists = new MemoryRecordStore<HubList>();
    const start = (source: HubArchiveSource) => new ContentService([], undefined, { hub: source, hubLists });
    expect(await start(hub).keptHubGuides()).toBeUndefined();
    await hub.upload(ref, await packArchive(ref, guide), PARSER_STAMPS.neoseeker);
    await hub.upload({ ...ref, id: '2' }, await packArchive(ref, guide), 'older-parser');
    await start(hub).hubGuides();

    const offline = start(fakeHub(false).hub);
    await expect(offline.hubGuides()).rejects.toThrow('timed out');
    expect(await offline.keptHubGuides()).toEqual({ notSaved: [ref], saved: new Set(), otherParser: 0 });
    expect(await start({ ...hub, base: 'https://other.test' }).keptHubGuides()).toBeUndefined();
    expect(await new ContentService([], undefined, { hubLists }).keptHubGuides()).toBeUndefined();
  });

  it('scrapes when the hub has no archive and asks the hub to build one, and skips the hub on refresh', async () => {
    const { hub, files, builds } = fakeHub();
    const { provider, calls } = scraper();
    const svc = new ContentService([provider], undefined, { hub, hubFirst: true, hubFoundHoldMs: 0 });
    await svc.getGuide(ref);
    expect(calls.fetch).toBe(1);
    expect(builds).toEqual([guideKey(ref)]);
    await hub.upload(ref, await packArchive(ref, guide), PARSER_STAMPS[ref.provider]);
    expect(files.size).toBe(1);
    await svc.getGuide(ref, { refresh: true });
    expect(calls.fetch).toBe(2);
  });

  it('on device mode scrapes without the hub; a guide picked from the hub list still comes from its archive', async () => {
    const { hub, builds } = fakeHub();
    await hub.upload(ref, await packArchive(ref, guide), PARSER_STAMPS[ref.provider]);
    const { provider, calls } = scraper();
    const svc = new ContentService([provider], undefined, { hub, hubFoundHoldMs: 0 });
    expect(await svc.getGuide(ref)).not.toEqual(guide);
    expect(calls.fetch).toBe(1);
    await svc.removeSaved(guideKey(ref));
    expect(await svc.getGuide(ref, { fromHub: true })).toEqual(guide);
    expect(calls.fetch).toBe(1);
    expect(builds).toEqual([]);
  });

  it('ignores an archive built by other parser code: hidden from the list, scraped instead', async () => {
    const { hub } = fakeHub();
    await hub.upload(ref, await packArchive(ref, guide), 'older-parser');
    const { provider, calls } = scraper();
    const svc = new ContentService([provider], undefined, { hub, hubFirst: true, hubFoundHoldMs: 0 });
    expect(await svc.hubGuides()).toMatchObject({ notSaved: [], otherParser: 1 });
    await svc.getGuide(ref);
    expect(calls.fetch).toBe(1);
  });

  it('fails the download when the hub is unreachable and there is no fallback (server mode)', async () => {
    const { provider, calls } = scraper();
    const svc = new ContentService([provider], undefined, { hub: fakeHub(false).hub, hubFirst: true });
    await svc.enqueue(ref);
    expect(calls.fetch).toBe(0);
    expect(svc.downloads().failed).toMatchObject([{ error: 'timed out' }]);
  });

  it('asks before scraping when the hub is unreachable: yes scrapes without asking the hub to build, no ends quietly', async () => {
    const asked: string[] = [];
    for (const answer of [true, false]) {
      const { provider, calls } = scraper();
      const { hub, builds } = fakeHub(false);
      const svc = new ContentService([provider], undefined, { hub, hubFirst: true, confirmHubFallback: async (reason) => { asked.push(reason); return answer; } });
      await svc.enqueue(ref);
      expect(calls.fetch).toBe(answer ? 1 : 0);
      expect(builds).toEqual([]);
      expect(svc.downloads().failed).toEqual([]);
    }
    expect(asked).toEqual(['timed out', 'timed out']);
  });
});

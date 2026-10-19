import { describe, expect, it } from 'vitest';
import { ContentService, type Game, type GuideProvider, type GuideRef, guideKey, toViewDoc } from '../src';

const game: Game = { provider: 'neoseeker', id: 'g', title: 'Game', url: 'https://x/g/' };
const ref: GuideRef = { provider: 'neoseeker', id: '1', gameId: 'g', title: 'Walkthrough', format: 'txt', url: 'https://x/g/faqs/1-a.html' };

function fake() {
  const calls = { search: 0, list: 0, fetch: 0 };
  const provider: GuideProvider = {
    id: 'neoseeker', name: 'Fake',
    async searchGames() { calls.search++; return [game]; },
    async listGuides() { calls.list++; return [ref]; },
    async fetchGuide() { calls.fetch++; return { kind: 'txt', text: 'hello\n\nworld' }; },
  };
  return { provider, calls };
}

describe('ContentService', () => {
  it('reuses search/list results within the ttl, refetches after', async () => {
    const { provider, calls } = fake();
    let t = 0;
    const svc = new ContentService([provider], undefined, { listTtlMs: 1000, now: () => t });
    await svc.searchGames('neoseeker', 'Chrono'); await svc.searchGames('neoseeker', ' chrono ');
    expect(calls.search).toBe(1);
    t = 2000;
    await svc.searchGames('neoseeker', 'chrono');
    expect(calls.search).toBe(2);
  });

  it('stamps gameTitle onto listed guides', async () => {
    const svc = new ContentService([fake().provider]);
    expect((await svc.listGuides(game))[0]?.gameTitle).toBe('Game');
  });

  it('saves on first fetch, serves from the store after, and dedupes concurrent fetches', async () => {
    const { provider, calls } = fake();
    const svc = new ContentService([provider]);
    await Promise.all([svc.getGuide(ref), svc.getGuide(ref)]);
    await svc.getGuide(ref);
    expect(calls.fetch).toBe(1);
    expect(await svc.isSaved(ref)).toBe(true);
    await svc.getGuide(ref, { refresh: true });
    expect(calls.fetch).toBe(2);
  });

  it('manages the offline library', async () => {
    const svc = new ContentService([fake().provider]);
    await svc.getGuide({ ...ref, gameTitle: 'Game' });
    const lib = await svc.library();
    expect(lib).toHaveLength(1);
    expect(lib[0]).toMatchObject({ key: guideKey(ref), bytes: 12 });
    expect(await svc.libraryBytes()).toBe(12);
    await svc.removeSaved(lib[0]!.key);
    expect(await svc.library()).toHaveLength(0);
  });

  it('does not save a guide whose fetch failed', async () => {
    const { provider } = fake();
    provider.fetchGuide = async () => { throw new Error('blocked'); };
    const svc = new ContentService([provider]);
    await expect(svc.getGuide(ref)).rejects.toThrow('blocked');
    expect(await svc.library()).toHaveLength(0);
  });
});

describe('toViewDoc', () => {
  it('turns txt into blocks + toc and passes html through', () => {
    const d = toViewDoc({ kind: 'txt', text: 'one\n\ntwo' });
    expect(d.kind === 'text' && d.blocks.length).toBe(2);
    expect(toViewDoc({ kind: 'html', html: '<p>x</p>', baseUrl: 'https://x/' }).kind).toBe('html');
  });
});

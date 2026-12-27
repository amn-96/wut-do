import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContentService, type GameRecord, type GuideNotes, type GuideProvider, type GuideRef, HubSync, MemoryGuideStore, MemoryRecordStore, type SyncPackage, type SyncRecord, parseBackup, serializeBackup } from '@wutdo/core';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';

const ADMIN = 'A'.repeat(43);
const HUB = 'http://hub.test';
const KEY = 'neoseeker:1';
const guide = (id = '1'): GuideRef => ({ provider: 'neoseeker', id, gameId: 'ct', gameTitle: 'Chrono Trigger', title: `Guide ${id}`, format: 'txt', url: `https://x/${id}` });
const provider: GuideProvider = {
  id: 'neoseeker', name: 'Fake',
  async searchGames() { return []; },
  async listGuides() { return []; },
  async fetchGuide() { return { kind: 'txt', text: 'text' }; },
};

let clock = 1000;
let app: ReturnType<typeof createApp>;
let requests: Array<{ method: string; path: string; body?: { state: Record<string, unknown> } }>;
let offline: boolean;
const startHub = (env: Record<string, string> = {}, dataDir = mkdtempSync(join(tmpdir(), 'hub-'))) => {
  app = createApp(loadConfig({ API_KEYS: ADMIN, DATA_DIR: dataDir, TRUSTED_PROXY: '1', ...env }), { browser: {} as never, plain: async () => { throw new Error('unused'); } }, () => {});
  return dataDir;
};
const ask = (path: string, init: RequestInit = {}) => app.request(path, { ...init, headers: { 'x-forwarded-proto': 'https', 'x-forwarded-for': '9.9.9.9', ...init.headers } });
const call = async (path: string, init: RequestInit = {}) => ask(`/api/v1${path}`, { ...init, headers: { authorization: `Bearer ${ADMIN}`, 'content-type': 'application/json', ...init.headers } });
const onHub = async (key = KEY) => (await (await call(`/sync/package?key=${key}`)).json()) as SyncPackage;
const patch = (body: object) => call('/sync/package', { method: 'PATCH', body: JSON.stringify(body) });

/** One installed app. `restart` is the same device with other options, e.g. unpaired. */
async function device(name: string) {
  const pairing = (await (await call('/pair/code', { method: 'POST' })).json()) as { code: string };
  const { key } = (await (await call('/pair', { method: 'POST', body: JSON.stringify({ code: pairing.code, name }) })).json()) as { key: string };
  const stores = { games: new MemoryRecordStore<GameRecord>(), notes: new MemoryRecordStore<GuideNotes>(), syncRecords: new MemoryRecordStore<SyncRecord>() };
  const bodies = new MemoryGuideStore();
  const logs: string[] = [];
  const start = (paired = true) => new ContentService([provider], bodies, { ...stores, now: () => (clock += 10), log: (line) => logs.push(line), sync: paired ? new HubSync(HUB, key) : undefined });
  return { svc: start(), restart: start, logs };
}
const labels = async (svc: ContentService) => (await svc.bookmarks(KEY)).map((b) => b.label);
const mark = (svc: ContentService, label: string) => svc.addBookmark(KEY, { label, pos: { line: 1 } });
/** Downloads the guide and waits for the sync that follows. */
const get = async (svc: ContentService, ref = guide()) => { await svc.getGuide(ref); await svc.sync.sync(`${ref.provider}:${ref.id}`); };
const writes = () => requests.filter((r) => r.method === 'PATCH');

beforeEach(() => {
  requests = [];
  offline = false;
  startHub();
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    if (offline) throw new TypeError('offline');
    requests.push({ method: init.method ?? 'GET', path: new URL(url).pathname, body: init.body ? JSON.parse(String(init.body)) : undefined });
    return ask(url.slice(HUB.length), init);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe('sync between devices', () => {
  it('the first device creates the package; a second one joins with its own bookmarks and both end up with all of them', async () => {
    const a = await device('Odin'), b = await device('Duo');
    await a.svc.getGuide(guide());
    await mark(a.svc, 'from A');
    await a.svc.savePosition(KEY, { line: 10 });
    await a.svc.sync.sync(KEY);
    expect(await onHub()).toMatchObject({ format: 'wutdo-sync', version: 1, updatedBy: 'Odin', ref: { id: '1' }, state: { position: { line: 10 } } });

    offline = true;
    await get(b.svc);
    await mark(b.svc, 'from B');
    await b.svc.savePosition(KEY, { line: 99 });
    offline = false;
    await b.svc.sync.sync(KEY);
    await a.svc.sync.sync(KEY, 'pull');
    for (const { svc } of [a, b]) {
      expect(await labels(svc)).toEqual(['from A', 'from B']);
      expect((await svc.savedGuide(KEY))!.position).toEqual({ line: 99 });
    }
    requests = [];
    await a.svc.sync.sync(KEY, 'pull');
    await b.svc.sync.sync(KEY, 'pull');
    expect(writes()).toEqual([]);
  });

  it('carries deletions over, and merges what both changed offline', async () => {
    const a = await device('A'), b = await device('B');
    await get(a.svc);
    const old = await mark(a.svc, 'old');
    await a.svc.sync.sync(KEY);
    await get(b.svc);
    expect(await labels(b.svc)).toEqual(['old']);

    await a.svc.removeBookmark(KEY, old.id);
    await mark(a.svc, 'new A');
    await mark(b.svc, 'new B');
    await a.svc.sync.sync(KEY);
    await b.svc.sync.sync(KEY); // answered 409, merged and sent again
    await a.svc.sync.sync(KEY, 'pull');
    expect(await labels(a.svc)).toEqual(['new A', 'new B']);
    expect(await labels(b.svc)).toEqual(['new A', 'new B']);
  });

  it('takes the place of the device read on last, even if its guide was opened first', async () => {
    const a = await device('A'), b = await device('B');
    await get(a.svc);
    await get(b.svc);
    await a.svc.markRead(KEY);
    await b.svc.markRead(KEY);
    await b.svc.savePosition(KEY, { line: 5 });
    await a.svc.savePosition(KEY, { line: 500 });
    await a.svc.sync.sync(KEY);
    await b.svc.sync.sync(KEY);
    expect((await b.svc.savedGuide(KEY))!.position).toEqual({ line: 500 });
  });

  it('resumes the guide read last on another device', async () => {
    const a = await device('A'), b = await device('B');
    for (const { svc } of [a, b]) { await get(svc); await get(svc, guide('2')); }
    await b.svc.markRead('neoseeker:2');
    await a.svc.markRead(KEY);
    await a.svc.sync.sync(KEY);
    await b.svc.sync.syncAll();
    expect((await b.svc.libraryGames())[0]!.lastGuide).toBe(KEY);
  });

  it('matches a guide by itself, not by the game it is filed under, and never adds a game', async () => {
    const a = await device('A'), b = await device('B');
    await a.svc.enqueue(guide(), { libraryKey: 'neoseeker:ct' });
    await mark(a.svc, 'spot');
    await get(a.svc, guide('2'));
    await a.svc.sync.sync(KEY);
    await b.svc.enqueue({ ...guide(), gameId: 'other' });
    await b.svc.sync.syncAll();
    expect(await labels(b.svc)).toEqual(['spot']);
    expect((await b.svc.library()).map((g) => g.key)).toEqual([KEY]);
  });
});

describe('what goes over the wire', () => {
  it('sends changed fields only, nothing when unchanged, and just the place while reading', async () => {
    const { svc } = await device('A');
    await get(svc);
    await mark(svc, 'x');
    await svc.sync.sync(KEY);
    requests = [];
    await svc.sync.sync(KEY);
    await svc.sync.sync(KEY, 'place');
    expect(requests).toEqual([]);

    await svc.savePosition(KEY, { line: 7 });
    await mark(svc, 'y');
    await svc.sync.sync(KEY, 'place');
    await svc.sync.sync(KEY, 'place');
    expect(requests).toHaveLength(1);
    expect(Object.keys(requests[0]!.body!.state).sort()).toEqual(['lastReadAt', 'position']);
    await svc.sync.sync(KEY);
    expect(Object.keys(writes()[1]!.body!.state)).toEqual(['bookmarks']);
    expect((await onHub()).state.bookmarks).toHaveLength(2);
  });

  it('shows a guide as syncing for a full second, even right after an earlier sync', async () => {
    const { svc } = await device('A');
    await get(svc);
    vi.useFakeTimers();
    try {
      await svc.sync.sync(KEY, 'pull');
      vi.advanceTimersByTime(800);
      await svc.sync.sync(KEY, 'pull');
      vi.advanceTimersByTime(900);
      expect([...svc.sync.syncing()]).toEqual([KEY]);
      vi.advanceTimersByTime(100);
      expect(svc.sync.syncing().size).toBe(0);
    } finally { vi.useRealTimers(); }
  });

  it('syncAll uploads every guide, runs at most once a minute, and pause stops it', async () => {
    const { svc } = await device('A');
    offline = true;
    await get(svc);
    await get(svc, guide('2'));
    offline = false;
    await svc.sync.syncAll();
    expect(((await (await call('/sync')).json()) as unknown[]).length).toBe(2);
    requests = [];
    await svc.sync.syncAll();
    expect(requests).toEqual([]);
    clock += 60_000;
    const running = svc.sync.syncAll();
    svc.sync.pause();
    await running;
    expect(requests.map((r) => r.path)).toEqual(['/api/v1/sync']);
  });

  it('a failure is logged and not retried until the next trigger, and does not hold up opening a guide', async () => {
    const { svc, logs } = await device('A');
    await get(svc);
    await svc.savePosition(KEY, { line: 3 });
    offline = true;
    await svc.sync.sync(KEY);
    expect(logs).toEqual(['sync failed: no connection']);
    const { saved } = await svc.openGuide(guide());
    expect(saved!.position).toEqual({ line: 3 });
    expect(logs).toHaveLength(1);
    offline = false;
    await svc.sync.sync(KEY);
    expect((await onHub()).state.position).toEqual({ line: 3 });
  });

  it('switched off it neither sends nor receives; switched on it catches up', async () => {
    const a = await device('A'), b = await device('B');
    await get(a.svc);
    await get(b.svc);
    await b.svc.sync.setOn([KEY], false);
    await mark(a.svc, 'while off');
    await a.svc.sync.sync(KEY);
    requests = [];
    await b.svc.openGuide(guide());
    await b.svc.sync.sync(KEY);
    expect(requests).toEqual([]);
    expect(await b.restart().sync.isOn([KEY])).toBe(false);
    await b.svc.sync.setOn([KEY], true);
    await b.svc.sync.sync(KEY);
    expect(await labels(b.svc)).toEqual(['while off']);
  });
});

describe('the hub copy survives', () => {
  const seeded = async () => {
    const a = await device('A');
    await get(a.svc);
    await mark(a.svc, 'keep me');
    await a.svc.sync.sync(KEY);
    return a;
  };

  it.each([
    ['delete without keeping progress', (svc: ContentService) => svc.removeGame('neoseeker:ct', false)],
    ['delete keeping progress', (svc: ContentService) => svc.removeGame('neoseeker:ct', true)],
    ['Delete all', (svc: ContentService) => svc.clearLibrary()],
    ['removing the guide', (svc: ContentService) => svc.removeSaved(KEY)],
  ])('%s, then a new download brings the progress back', async (_, remove) => {
    const { svc } = await seeded();
    await remove(svc);
    await get(svc);
    expect(await labels(svc)).toEqual(['keep me']);
    expect((await onHub()).state.bookmarks).toHaveLength(1);
  });

  it('a delete and new download while no hub is set up, then pairing again', async () => {
    const { restart } = await seeded();
    const unpaired = restart(false);
    await unpaired.removeGame('neoseeker:ct', false);
    await unpaired.getGuide(guide());
    const again = restart();
    await again.sync.syncAll();
    expect(await labels(again)).toEqual(['keep me']);
  });

  it('importing an older backup after a delete adds to it', async () => {
    const { svc } = await seeded();
    const backup = serializeBackup(await svc.exportGames());
    await mark(svc, 'later');
    await svc.sync.sync(KEY);
    await svc.clearLibrary();
    await svc.importBackup(parseBackup(backup));
    await svc.sync.sync(KEY, 'pull');
    expect(await labels(svc)).toEqual(['keep me', 'later']);
  });

  it('a wiped hub is filled again, and nothing local is taken for deleted', async () => {
    const a = await seeded();
    const b = await device('B');
    await get(b.svc);
    // Same keys, empty sync store: device keys live beside it.
    startHub();
    vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => ask(url.slice(HUB.length), { ...init, headers: { ...init.headers, authorization: `Bearer ${ADMIN}` } }));
    await b.svc.removeBookmark(KEY, (await b.svc.bookmarks(KEY))[0]!.id);
    await b.svc.sync.sync(KEY, 'pull');
    await a.svc.sync.sync(KEY, 'pull');
    expect(await labels(a.svc)).toEqual(['keep me']);
    expect((await onHub()).state.bookmarks).toHaveLength(1);
  });

  it('fields from a newer app survive a write by this one, and a newer version is left alone', async () => {
    const { svc } = await seeded();
    const before = await onHub();
    await patch({ key: KEY, ref: before.ref, version: 1, baseRev: before.rev, state: { searches: [{ id: 's' }] } });
    await mark(svc, 'mine');
    await svc.sync.sync(KEY);
    expect((await onHub()).state).toMatchObject({ searches: [{ id: 's' }], bookmarks: [{ label: 'keep me' }, { label: 'mine' }] });

    const now = await onHub();
    await patch({ key: KEY, ref: now.ref, version: 2, baseRev: now.rev, state: { bookmarks: { other: 'shape' } } });
    await mark(svc, 'after');
    await svc.sync.sync(KEY);
    expect((await onHub()).state.bookmarks).toEqual({ other: 'shape' });
    expect(await labels(svc)).toEqual(['keep me', 'mine', 'after']);
  });
});

describe('hub routes', () => {
  const body = { key: KEY, ref: guide(), version: 1, state: { bookmarks: [] } };

  it('keeps packages across a restart, and refuses a write that is behind', async () => {
    const dir = startHub();
    const { rev } = (await (await patch(body)).json()) as { rev: string };
    startHub({}, dir);
    expect((await onHub()).rev).toBe(rev);
    expect((await patch(body)).status).toBe(409);
    const both = await Promise.all([patch({ ...body, baseRev: rev }), patch({ ...body, baseRev: rev })]);
    expect(both.map((res) => res.status)).toEqual([200, 409]);
    expect((await patch({ key: KEY })).status).toBe(400);
  });

  it('is open to the web login, whose records load from a file written before sync', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'hub-'));
    writeFileSync(join(dir, 'webstate.json'), JSON.stringify({ games: { g: { key: 'g' } }, notes: {} }));
    startHub({ HUB_USER: 'me', HUB_PASSWORD: 'pw' }, dir);
    const login = await call('/login', { method: 'POST', body: JSON.stringify({ user: 'me', password: 'pw' }) });
    const web = (path: string, init: RequestInit = {}) => ask(`/api/v1${path}`, { ...init, headers: { cookie: login.headers.get('set-cookie')!.split(';')[0]!, 'content-type': 'application/json' } });
    expect(await (await web('/webstate/games')).json()).toEqual([{ key: 'g' }]);
    expect(await (await web('/webstate/sync')).json()).toEqual([]);
    expect(await (await web('/sync/package', { method: 'PATCH', body: JSON.stringify(body) })).json()).toMatchObject({ updatedBy: 'Web' });
    expect((await web('/sync')).status).toBe(200);
    expect((await ask('/api/v1/sync')).status).toBe(401);
  });
});

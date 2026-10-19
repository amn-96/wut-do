import { type ContentService, type GuideRef, type LibraryGame, type LibraryGuide, matchesGame } from '@guide-shelf/core';
import { useCallback, useEffect, useState } from 'react';

const fmt = (n: number) => (n > 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n > 2 ** 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const day = (t?: number) => (t ? new Date(t).toLocaleDateString() : '');
const WARN_AT = 0.8; // of the browser's storage quota

interface StorageInfo { usage: number; quota: number; persisted: boolean | null }

/** What the browser allows this origin and whether saved guides are protected from automatic clearing. Asks for protection once. */
function useStorage(deps: unknown) {
  const [s, setS] = useState<StorageInfo | null>(null);
  useEffect(() => {
    const api = navigator.storage;
    if (!api?.estimate) return;
    (async () => {
      const { usage = 0, quota = 0 } = await api.estimate();
      let persisted: boolean | null = (await api.persisted?.()) ?? null;
      if (persisted === false && api.persist) persisted = await api.persist();
      setS({ usage, quota, persisted });
    })().catch(() => {});
  }, [deps]);
  return s;
}

/**
 * Offline guide list: saved guides grouped by game, pinned games first, then most recently read. Filter by game title, pin, mark a
 * game finished, re-download or delete a guide. Nothing is ever deleted automatically; near the storage limit it suggests candidates.
 */
export function Library({ service, onOpen }: { service: ContentService; onOpen: (ref: GuideRef) => void }) {
  const [all, setAll] = useState<LibraryGame[] | null>(null);
  const [filter, setFilter] = useState('');
  const [hideFinished, setHideFinished] = useState(false);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const reload = useCallback(() => { service.libraryGames().then(setAll); }, [service]);
  useEffect(reload, [reload]);
  const storage = useStorage(all);

  if (!all) return <p>Loading…</p>;
  if (all.length === 0) return <p>No saved guides yet. Open a guide and it is saved here for offline reading.</p>;

  const games = all.filter((g) => matchesGame(g.title, filter) && !(hideFinished && g.finished));
  const guides = all.flatMap((g) => g.guides);
  const total = guides.reduce((n, e) => n + e.bytes, 0);

  const act = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); } catch (e) { setErr(String((e as Error).message ?? e)); } reload(); };
  const redownload = (e: LibraryGuide) => act(async () => {
    setBusy((b) => ({ ...b, [e.key]: 'starting…' }));
    try {
      await service.getGuide(e.ref, { refresh: true, onProgress: (d, t, phase) => setBusy((b) => ({ ...b, [e.key]: `${phase === 'images' ? 'images' : 'page'} ${d}/${t}` })) });
    } finally {
      setBusy(({ [e.key]: _, ...rest }) => rest);
    }
  });
  const remove = (e: LibraryGuide) => act(() => service.removeSaved(e.key));

  const near = storage && storage.quota > 0 && storage.usage / storage.quota >= WARN_AT;
  const pinned = new Set(all.filter((g) => g.pinned).flatMap((g) => g.guides.map((x) => x.key)));
  const candidates = near && {
    biggest: [...guides].sort((a, b) => b.bytes - a.bytes).slice(0, 5),
    oldest: guides.filter((x) => !pinned.has(x.key)).sort((a, b) => (a.lastReadAt ?? a.savedAt) - (b.lastReadAt ?? b.savedAt)).slice(0, 5),
  };
  const row = (e: LibraryGuide, extra?: string) => (
    <li key={e.key}>
      <a href="#" onClick={(ev) => { ev.preventDefault(); onOpen(e.ref); }}>{e.ref.title}</a>{' '}
      <small>{[extra, e.ref.author, fmt(e.bytes), e.lastReadAt ? `read ${day(e.lastReadAt)}` : `saved ${day(e.savedAt)}`, e.bookmarks ? `${e.bookmarks} bookmark${e.bookmarks > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}</small>{' '}
      {busy[e.key] ? <small className="busy">re-downloading {busy[e.key]}</small> : <>
        <button onClick={() => redownload(e)} title="Fetch a fresh copy; the saved one stays until it has fully arrived">re-download</button>{' '}
        <button onClick={() => remove(e)}>delete</button>
      </>}
    </li>
  );

  return (
    <div className="library">
      <p>
        {guides.length} guides, {fmt(total)}
        {storage && storage.quota > 0 && <> · device storage {fmt(storage.usage)} of {fmt(storage.quota)} ({Math.round((storage.usage / storage.quota) * 100)}%)</>}
        {storage?.persisted != null && <> · <small>{storage.persisted ? 'protected from automatic clearing' : 'not protected from automatic clearing (the browser decides)'}</small></>}
        {' '}<button onClick={() => act(async () => { if (confirm('Delete all saved guides?')) await service.clearLibrary(); })}>Delete all</button>
      </p>
      {candidates && (
        <div className="warn">
          <b>Storage is over {Math.round(WARN_AT * 100)}% full.</b> Nothing is deleted automatically. Candidates to delete:
          <h5>Biggest</h5><ul>{candidates.biggest.map((e) => row(e, e.ref.gameTitle))}</ul>
          <h5>Least recently read (unpinned)</h5><ul>{candidates.oldest.map((e) => row(e, e.ref.gameTitle))}</ul>
        </div>
      )}
      {err && <p className="err">{err}</p>}
      <div className="lib-filter">
        <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter games" aria-label="Filter games" />
        <label className="toggle"><input type="checkbox" checked={hideFinished} onChange={(e) => setHideFinished(e.target.checked)} /> hide finished</label>
      </div>
      {games.length === 0 && <p>No saved games match.</p>}
      {games.map((g) => (
        <section key={g.key} className={g.finished ? 'finished' : ''}>
          <h4>
            <button className={`pin${g.pinned ? ' on' : ''}`} onClick={() => act(() => service.setPinned(g.key, !g.pinned))} aria-pressed={g.pinned} title={g.pinned ? 'Unpin' : 'Pin to top'}>{g.pinned ? '★' : '☆'}</button>{' '}
            {g.title} <small>{g.provider}</small>{' '}
            <label className="toggle"><input type="checkbox" checked={g.finished} onChange={(e) => act(() => service.setFinished(g.key, e.target.checked))} /> finished</label>
          </h4>
          <ul>{g.guides.map((e) => row(e, e.ref.platform))}</ul>
        </section>
      ))}
    </div>
  );
}

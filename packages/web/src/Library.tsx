import { type ContentService, type GuideRef, type LibraryGame, type SavedGuide, matchesGame } from '@guide-shelf/core';
import { useCallback, useEffect, useState } from 'react';
import { exportBackup } from './backupFile';
import { Icon } from './Icon';
import { Empty, Notice, Switch } from './ui';

export const fmt = (n: number) => (n > 2 ** 30 ? `${(n / 2 ** 30).toFixed(1)} GB` : n > 2 ** 20 ? `${(n / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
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
export function Library({ service, onOpen }: { service: ContentService; onOpen: (ref: GuideRef) => Promise<void> }) {
  const [all, setAll] = useState<LibraryGame[] | null>(null);
  const [filter, setFilter] = useState('');
  const [hideFinished, setHideFinished] = useState(false);
  const [busy, setBusy] = useState<Record<string, string>>({});
  const [err, setErr] = useState('');
  const reload = useCallback(() => { service.libraryGames().then(setAll); }, [service]);
  useEffect(reload, [reload]);
  const storage = useStorage(all);

  if (!all) return <main className="screen"><h1>Library</h1><div className="skeleton" aria-busy="true"><div /><div /><div /></div></main>;
  if (all.length === 0) return <main className="screen"><h1>Library</h1><Empty icon="collections_bookmark" title="No saved guides yet">Open a guide and it is saved here for offline reading.</Empty></main>;

  const games = all.filter((g) => matchesGame(g.title, filter) && !(hideFinished && g.finished));
  const guides = all.flatMap((g) => g.guides);
  const total = guides.reduce((n, e) => n + e.bytes, 0);

  const act = async (fn: () => Promise<unknown>) => { setErr(''); try { await fn(); } catch (e) { setErr(String((e as Error).message ?? e)); } reload(); };
  const open = (ref: GuideRef) => act(() => onOpen(ref));
  const redownload = (e: SavedGuide) => act(async () => {
    setBusy((b) => ({ ...b, [e.key]: 'starting…' }));
    try {
      await service.getGuide(e.ref, { refresh: true, onProgress: (d, t, phase) => setBusy((b) => ({ ...b, [e.key]: `${phase === 'images' ? 'images' : 'page'} ${d}/${t}` })) });
    } finally {
      setBusy(({ [e.key]: _, ...rest }) => rest);
    }
  });
  const remove = (e: SavedGuide) => act(() => service.removeSaved(e.key));

  const near = storage && storage.quota > 0 && storage.usage / storage.quota >= WARN_AT;
  const pinned = new Set(all.filter((g) => g.pinned).flatMap((g) => g.guides.map((x) => x.key)));
  const candidates = near && {
    biggest: [...guides].sort((a, b) => b.bytes - a.bytes).slice(0, 5),
    oldest: guides.filter((x) => !pinned.has(x.key)).sort((a, b) => (a.lastReadAt ?? a.savedAt) - (b.lastReadAt ?? b.savedAt)).slice(0, 5),
  };
  const guideRow = (e: SavedGuide, extra?: string) => (
    <div className="guide-row" key={e.key}>
      <button className="row" onClick={() => open(e.ref)}>
        <span className="row-main">
          <span className="row-title">{e.ref.title}</span>
          <span className="row-meta">
            {busy[e.key] ? `re-downloading ${busy[e.key]}` : [extra, e.ref.author, fmt(e.bytes), e.lastReadAt ? `read ${day(e.lastReadAt)}` : `saved ${day(e.savedAt)}`, e.bookmarks.length ? `${e.bookmarks.length} bookmark${e.bookmarks.length > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ')}
          </span>
        </span>
      </button>
      <button className="icon-btn" disabled={!!busy[e.key]} onClick={() => redownload(e)} aria-label="Re-download" title="Fetch a fresh copy; the saved one stays until it has fully arrived"><Icon name="refresh" /></button>
      <button className="icon-btn" disabled={!!busy[e.key]} onClick={() => remove(e)} aria-label="Delete"><Icon name="delete" /></button>
    </div>
  );
  const pct = storage && storage.quota > 0 ? storage.usage / storage.quota : 0;

  return (
    <main className="screen library">
      <h1>Library</h1>
      <div className="lib-head">
        <div className="field">
          <Icon name="search" />
          <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter games" aria-label="Filter games" />
        </div>
        <label className="switch-label"><Switch checked={hideFinished} onChange={setHideFinished} label="Hide finished" />Hide finished</label>
      </div>
      <p className="row-meta">
        {guides.length} guides, {fmt(total)}
        {storage && storage.quota > 0 && <> · {fmt(storage.usage)} of {fmt(storage.quota)} ({Math.round(pct * 100)}%)</>}
        {storage?.persisted != null && <> · {storage.persisted ? 'protected from automatic clearing' : 'not protected from automatic clearing'}</>}
      </p>
      {storage && storage.quota > 0 && <div className={`meter${near ? ' warn' : ''}`}><div style={{ width: `${Math.max(1, pct * 100)}%` }} /></div>}
      {candidates && (
        <div className="notice warn">
          <Icon name="warning" />
          <div>
            <b>Storage is over {Math.round(WARN_AT * 100)}% full.</b> Nothing is deleted automatically. Candidates to delete:
            <h3>Biggest</h3>{candidates.biggest.map((e) => guideRow(e, e.ref.gameTitle))}
            <h3>Least recently read (unpinned)</h3>{candidates.oldest.map((e) => guideRow(e, e.ref.gameTitle))}
          </div>
        </div>
      )}
      <Notice err={err} />
      {games.length === 0 && <Empty icon="filter_list_off" title="No saved games match" />}
      {games.map((g) => (
        <details key={g.key} className={`group${g.finished ? ' finished' : ''}`} open={!g.finished}>
          <summary>
            <Icon name="chevron_right" />
            <button className="icon-btn" onClick={(e) => { e.preventDefault(); act(() => exportBackup(service, [g.key], g.title)); }} aria-label={`Export ${g.title}`} title="Export this game with its guides, bookmarks and position"><Icon name="download" /></button>
            <button className={`icon-btn${g.pinned ? ' on' : ''}`} onClick={(e) => { e.preventDefault(); act(() => service.setPinned(g.key, !g.pinned)); }} aria-pressed={g.pinned} aria-label={g.pinned ? 'Unpin' : 'Pin to top'}><Icon name={g.pinned ? 'star' : 'star_outline'} /></button>
            <span className="row-main"><span className="row-title">{g.title}</span></span>
            <span className="chip">{g.sources[0]!.provider}</span>
            <button className={`chip toggle${g.finished ? ' ok' : ''}`} onClick={(e) => { e.preventDefault(); act(() => service.setFinished(g.key, !g.finished)); }} aria-pressed={g.finished}>{g.finished && <Icon name="check" />}finished</button>
            <span className="count">{g.guides.length}</span>
          </summary>
          {g.guides.map((e) => guideRow(e, e.ref.platform))}
        </details>
      ))}
    </main>
  );
}

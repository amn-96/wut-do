import { Fragment, useEffect, useState } from 'react';
import { type ContentService, type GuideRef, type LibraryGame, type SavedGuide, type StorageUse, guideKey } from '@wutdo/core';
import { Icon } from './Icon';
import type { Position } from './position';
import { Sheet } from './Sheet';
import { Notice, StorageParts, fmt, progressLabel, useDownloads, useGuard } from './ui';

const day = (t?: number) => (t ? new Date(t).toLocaleDateString() : '');

/**
 * One game's menu: open any of its guides, jump to a bookmark in any of them, and the game-level actions. Opened from a tile's
 * long-press or overflow button; anything else that knows a game key (the controller's X, later) opens it the same way, through
 * `Home`'s `menuKey` state.
 */
export function GameMenu({ game, service, updates, onOpen, onDex, onAchievements, onChanged, onClose }: {
  game: LibraryGame;
  service: ContentService;
  /** The game's guides the hub has a newer copy of. */
  updates: SavedGuide[];
  /** Opens a guide, at `pos` when given (a bookmark), else where it was left. */
  onOpen: (guide: SavedGuide, pos?: Position) => void;
  /** Set for Pokémon games. */
  onDex?: () => void;
  /** Unset when RetroAchievements is not set up. */
  onAchievements?: () => void;
  onChanged: () => void;
  onClose: () => void;
}) {
  const { err, guard } = useGuard();
  const downloads = useDownloads(service);
  const act = (fn: () => Promise<unknown>, close = false) => guard(async () => { await fn(); onChanged(); if (close) onClose(); });
  const mine = (ref: Pick<GuideRef, 'provider' | 'id'>) => game.guides.some((g) => g.key === guideKey(ref));
  const working = downloads.queued.some(mine) || (!!downloads.current && mine(downloads.current.ref));
  const redownload = () => act(() => Promise.all(game.guides.map((g) => service.enqueue(g.ref, { refresh: true }))));
  const update = () => act(() => Promise.all(updates.map((g) => service.enqueue(g.ref, { refresh: true, fromHub: true }))));
  const bookmarks = game.guides.flatMap((g) => g.bookmarks.map((b) => ({ guide: g, bookmark: b })));
  const retryImages = (g: SavedGuide) => act(() => service.retryImages(g.key));
  const retryPages = (g: SavedGuide) => act(() => service.retryPages(g.key));
  const size = game.guides.reduce((n, g) => n + g.bytes, 0);
  const [upload, setUpload] = useState<'idle' | 'busy' | 'done'>('idle');
  const [deleting, setDeleting] = useState(false);
  const [syncOn, setSyncOn] = useState(false);
  const keys = game.guides.map((g) => g.key);
  useEffect(() => { void service.sync.isOn(keys).then(setSyncOn); }, [service, keys.join()]);
  const [storage, setStorage] = useState<StorageUse>();
  useEffect(() => { void service.storageUse(game.key).then(setStorage); }, [service, game]);
  const uploadAll = () => act(async () => {
    setUpload('busy');
    try {
      await Promise.all(game.guides.map((g) => service.uploadToHub(g.key)));
      setUpload('done');
    } catch (e) {
      setUpload('idle');
      throw e;
    }
  });

  return (
    <>
    <Sheet title={game.title} onClose={onClose}>
      <div className="menu-actions icons">
        <div>
          <button className={`tonal${game.pinned ? ' on' : ''}`} aria-pressed={game.pinned} aria-label="Pin" title="Pin" onClick={() => act(() => service.setPinned(game.key, !game.pinned))}><Icon name="push_pin" /></button>
          <button className={`tonal${game.finished ? ' on' : ''}`} aria-pressed={game.finished} aria-label="Finished" title="Finished" onClick={() => act(() => service.setFinished(game.key, !game.finished))}><Icon name="check_circle" /></button>
          {onAchievements && <button className="tonal" aria-label="Achievements" title="Achievements" onClick={onAchievements}><Icon name="trophy" /></button>}
        </div>
        <div>
          {service.hasHub && <button className={`tonal${syncOn ? ' on' : ''}`} aria-pressed={syncOn} aria-label="Sync" title="Sync" onClick={() => { setSyncOn(!syncOn); void service.sync.setOn(keys, !syncOn); }}><Icon name="sync" /></button>}
          {updates.length
            ? <button className="tonal update" disabled={working} aria-label="Update from hub" title="Update from hub" onClick={update}><Icon name="cloud_download" /></button>
            : <button className="tonal" disabled={working} aria-label="Re-download" title="Re-download" onClick={redownload}><Icon name="downloading" /></button>}
          {service.hasHub && <button className="tonal" disabled={upload === 'busy'} aria-label="Upload to hub" title="Upload to hub" onClick={uploadAll}><Icon name="cloud_upload" /></button>}
          <button className="filled danger" aria-label="Delete" title="Delete" onClick={() => setDeleting(true)}><Icon name="delete" /></button>
        </div>
      </div>
      {upload !== 'idle' && <p className="note" role="status">{upload === 'busy' ? `Uploading ${fmt(size)} to hub…` : 'Uploaded to hub.'}</p>}
      {downloads.current && mine(downloads.current.ref) && <p className="note" role="status">Re-downloading {downloads.current.ref.title}: {progressLabel(downloads.current)}</p>}
      <Notice err={err} />
      <h3>Guides</h3>
      {game.guides.map((g) => (
        <Fragment key={g.key}>
        <button className="row" onClick={() => onOpen(g)}>
          <span className="row-main">
            <span className="row-title">{g.ref.title}</span>
            <span className="row-meta">{[service.sources().find((source) => source.id === g.ref.provider)?.name, g.ref.author, fmt(g.bytes), g.lastReadAt ? `read ${day(g.lastReadAt)}` : `saved ${day(g.savedAt)}`].filter(Boolean).join(' · ')}</span>
          </span>
          {updates.includes(g) && <span className="chip new">Update</span>}
          {!g.lastReadAt && <span className="chip new">New</span>}
          {g.key === game.lastGuide && <span className="chip tint">Last read</span>}
        </button>
        {!!g.missingPages && <button className="row" onClick={() => retryPages(g)}><Icon name="refresh" /><span className="row-main"><span className="row-title">Retry {g.missingPages} missing pages</span></span></button>}
        {!!g.failedImages?.length && <button className="row" onClick={() => retryImages(g)}><Icon name="refresh" /><span className="row-main"><span className="row-title">Retry {g.failedImages.length} missing images</span></span></button>}
        </Fragment>
      ))}
      {onDex && <button className="row" onClick={onDex}><Icon name="pokedex" /><span className="row-main"><span className="row-title">Pokédex</span></span></button>}
      {bookmarks.length > 0 && <h3>Bookmarks</h3>}
      {bookmarks.map(({ guide, bookmark }) => (
        <button key={bookmark.id} className="row" onClick={() => onOpen(guide, bookmark.pos)}>
          <Icon name="bookmark" />
          <span className="row-main">
            <span className="row-title">{bookmark.label}</span>
            {game.guides.length > 1 && <span className="row-meta">{guide.ref.title}</span>}
          </span>
        </button>
      ))}
      {storage && <>
        <h3>Storage <small>{fmt(Object.values(storage).reduce((total, bytes) => total + bytes, 0))}</small></h3>
        <StorageParts use={{ ...storage, text: undefined }} onClearSearch={() => act(() => service.clearSearchData(game.key))} />
      </>}
    </Sheet>
    {deleting && <DeleteGame game={game} onCancel={() => setDeleting(false)} onDelete={(keepNotes) => { setDeleting(false); act(() => service.removeGame(game.key, keepNotes), true); }} />}
    </>
  );
}

function DeleteGame({ game, onCancel, onDelete }: { game: LibraryGame; onCancel: () => void; onDelete: (keepNotes: boolean) => void }) {
  const [keep, setKeep] = useState(true);
  return (
    <Sheet popup title={`Delete ${game.title}?`} onClose={onCancel}>
      {(close) => <>
      <p className="note">Removes {game.guides.length} saved guide(s).</p>
      <div className="menu-actions">
        <label className="check"><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />Keep progress?</label>
        <button className="tonal" onClick={() => close()}>Cancel</button>
        <button className="filled danger" onClick={() => onDelete(keep)}>Delete</button>
      </div>
      </>}
    </Sheet>
  );
}

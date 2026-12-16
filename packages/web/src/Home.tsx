import { type ContentService, type GuideRef, type LibraryGame, type SavedGuide, matchesGame, resumeGuide } from '@guide-shelf/core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Downloads } from './Downloads';
import { GameMenu } from './GameMenu';
import { Icon } from './Icon';
import { type Position, useLocalUrls } from './position';
import { makeThumb } from './thumb';
import { useStretch } from './stretch';
import { Empty, Notice, ProgressMeter, fmt, progressLabel, useDownloads } from './ui';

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

function GameTile({ game, artUrl, onOpen, onMenu }: { game: LibraryGame; artUrl?: string; onOpen: () => void; onMenu: () => void }) {
  const n = game.guides.length;
  return (
    <div className={`tile${artUrl ? '' : ' blank'}${game.finished ? ' finished' : ''}`} onContextMenu={(e) => { e.preventDefault(); onMenu(); }} data-game={game.key}>
      <button className="tile-main" onClick={onOpen} aria-label={`Open ${game.title}`}>
        <span className="art">{game.guides.some((g) => !g.lastReadAt) && <span className="badge-new">New</span>}{artUrl ? <img src={artUrl} alt="" draggable={false} /> : <span className="name">{game.title}</span>}</span>
        <span className="meta"><b>{game.title}</b><small>{game.finished ? 'Finished' : `${n} guide${n === 1 ? '' : 's'}`}</small></span>
      </button>
      {game.pinned && <span className="badge-pin" title="Pinned"><Icon name="push_pin" /></span>}
      {game.finished && <span className="badge-done" title="Finished"><Icon name="check" /></span>}
      <button className="more" onClick={onMenu} aria-label={`${game.title} menu`}><Icon name="more_vert" /></button>
    </div>
  );
}

/**
 * Home: the offline games as a grid of art tiles (pinned first, then most recently read). Tap resumes the game's last guide;
 * long-press or the overflow button opens its menu. Games saved before art existed get theirs lazily, one at a time.
 */
export function Home({ service, active, shown, onOpenGuide, onAdd, onSettings }: {
  service: ContentService;
  /** False while another screen covers home; reloads the list each time it returns. */
  active: boolean;
  /** Stays true under an overlay, which shows home blurred through it. */
  shown: boolean;
  onOpenGuide: (ref: GuideRef) => Promise<void>;
  onAdd: () => void;
  onSettings: () => void;
}) {
  const [all, setAll] = useState<LibraryGame[] | null>(null);
  const [filter, setFilter] = useState('');
  const [hideFinished, setHideFinished] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [showDownloads, setShowDownloads] = useState(false);
  const reload = useCallback(() => { service.libraryGames().then(setAll); }, [service]);
  const downloads = useDownloads(service);
  const downloading = downloads.current;
  useEffect(() => { if (active) reload(); }, [active, reload, downloading?.ref.id]);
  useEffect(() => {
    if (!active || !all) return;
    let changed = false;
    (async () => {
      for (const g of all) {
        if (!g.art?.image) changed = (await service.ensureArt(g.key)) || changed;
        else if (!g.art.thumb) { await service.saveArtThumb(g.key, await makeThumb(g.art.image)); changed = true; }
      }
      if (changed) reload();
    })();
  }, [active, all, service, reload]);
  const storage = useStorage(all);
  const arts = useMemo(() => Object.fromEntries((all ?? []).flatMap((g) => (g.art?.image ? [[g.key, g.art.thumb ?? g.art.image]] : []))), [all]);
  const artUrls = useLocalUrls(arts);

  const open = async (guide: SavedGuide, pos?: Position) => {
    setErr('');
    try {
      if (pos) await service.savePosition(guide.key, pos);
      setMenuKey(null);
      await onOpenGuide(guide.ref);
    } catch (e) { setErr(String((e as Error).message ?? e)); }
  };

  const games = (all ?? []).filter((g) => matchesGame(g.title, filter) && !(hideFinished && g.finished));
  const guides = (all ?? []).flatMap((g) => g.guides);
  const pct = storage && storage.quota > 0 ? storage.usage / storage.quota : 0;
  const menuGame = all?.find((g) => g.key === menuKey);
  const content = useRef<HTMLDivElement>(null);
  useStretch(content, active && !menuGame && !showDownloads);

  return (
    <main className="home" hidden={!shown} inert={!active}>
      <header className="app-bar glass">
        {filtering ? (
          <div className="field">
            <Icon name="search" />
            <input autoFocus type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter games" aria-label="Filter games" />
            <button className="icon-btn" onClick={() => { setFilter(''); setFiltering(false); }} aria-label="Close filter"><Icon name="close" /></button>
          </div>
        ) : (
          <>
            <Icon name="menu_book" />
            <h1>Game Guide Duo</h1>
            {all && all.length > 0 && <span className="sub">{guides.length} guide{guides.length === 1 ? '' : 's'}</span>}
            <span className="spacer" />
            {all && all.length > 0 && <button className="icon-btn" onClick={() => setFiltering(true)} aria-label="Filter games"><Icon name="search" /></button>}
            {all && all.length > 0 && <button className={`icon-btn${hideFinished ? ' on' : ''}`} aria-pressed={hideFinished} onClick={() => setHideFinished(!hideFinished)} aria-label="Hide finished"><Icon name="visibility_off" /></button>}
          </>
        )}
        <button className="icon-btn" onClick={onSettings} aria-label="Settings"><Icon name="settings" /></button>
      </header>
      <div ref={content}>
      <Notice err={err} />
      {all?.length === 0 && <Empty icon="menu_book" title="No games yet">Tap Add Game to find a guide.</Empty>}
      {all && all.length > 0 && games.length === 0 && <Empty icon="filter_list_off" title="No saved games match" />}
      <div className="grid">
        {games.map((g) => <GameTile key={g.key} game={g} artUrl={artUrls(g.key)} onOpen={() => open(resumeGuide(g))} onMenu={() => setMenuKey(g.key)} />)}
      </div>
      {all && all.length > 0 && (
        <footer className="storage">
          {pct >= WARN_AT && <div className="notice warn"><Icon name="warning" /><div><b>Storage is over {Math.round(WARN_AT * 100)}% full.</b> Free space from a game's menu.</div></div>}
          <p className="row-meta">
            {fmt(guides.reduce((n, g) => n + g.bytes, 0))} saved
            {storage && storage.quota > 0 && <> · {fmt(storage.usage)} of {fmt(storage.quota)} used</>}
            {storage?.persisted === false && <> · not protected from automatic clearing</>}
          </p>
          {storage && storage.quota > 0 && <div className={`meter${pct >= WARN_AT ? ' warn' : ''}`}><div style={{ width: `${Math.max(1, pct * 100)}%` }} /></div>}
        </footer>
      )}
      </div>
      {downloading ? (
        <button className="fab busy drift" onClick={() => setShowDownloads(true)} role="status">
          <span className="spinner" />
          <span className="fab-text"><b>{downloading.ref.title}</b><small>{progressLabel(downloading)}{downloads.queued.length > 0 && ` · +${downloads.queued.length} queued`}</small></span>
          <ProgressMeter {...downloading} />
        </button>
      ) : (
        <button className="fab drift" onClick={downloads.failed.length ? () => setShowDownloads(true) : onAdd}>
          <Icon name={downloads.failed.length ? 'error' : 'add'} />{downloads.failed.length ? `${downloads.failed.length} failed` : 'Add Game'}
        </button>
      )}
      {showDownloads && <Downloads service={service} onAdd={() => { setShowDownloads(false); onAdd(); }} onClose={() => setShowDownloads(false)} />}
      {menuGame && <GameMenu game={menuGame} service={service} onOpen={open} onChanged={reload} onClose={() => setMenuKey(null)} />}
    </main>
  );
}

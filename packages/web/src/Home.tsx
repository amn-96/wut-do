import { type ContentService, type GuideRef, type LibraryGame, type SavedGuide, matchesGame, resumeGuide } from '@guide-shelf/core';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { GameMenu, fmt } from './GameMenu';
import { Icon } from './Icon';
import { type Position, useLocalUrls } from './position';
import { Empty, Notice, Switch } from './ui';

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
  return (
    <div className={`tile${artUrl ? '' : ' blank'}${game.finished ? ' finished' : ''}`} onContextMenu={(e) => { e.preventDefault(); onMenu(); }}>
      <button className="tile-main" onClick={onOpen} aria-label={`Open ${game.title}`}>
        {artUrl && <img src={artUrl} alt="" draggable={false} />}
        <span className="name">{game.title}</span>
      </button>
      {game.pinned && <span className="badge-pin" title="Pinned"><Icon name="push_pin" /></span>}
      {game.finished && <span className="badge-done" title="Finished"><Icon name="check_circle" /></span>}
      <button className="more" onClick={onMenu} aria-label={`${game.title} menu`}><Icon name="more_vert" /></button>
    </div>
  );
}

/**
 * Home: the offline games as a grid of art tiles (pinned first, then most recently read). Tap resumes the game's last guide;
 * long-press or the overflow button opens its menu. Games saved before art existed get theirs lazily, one at a time.
 */
export function Home({ service, active, onOpenGuide, onAdd, onSettings }: {
  service: ContentService;
  /** False while another screen covers home; reloads the list each time it returns. */
  active: boolean;
  onOpenGuide: (ref: GuideRef) => Promise<void>;
  onAdd: () => void;
  onSettings: () => void;
}) {
  const [all, setAll] = useState<LibraryGame[] | null>(null);
  const [filter, setFilter] = useState('');
  const [hideFinished, setHideFinished] = useState(false);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const reload = useCallback(() => { service.libraryGames().then(setAll); }, [service]);
  useEffect(() => { if (active) reload(); }, [active, reload]);
  useEffect(() => {
    if (!active || !all) return;
    let changed = false;
    (async () => {
      for (const g of all) if (!g.art?.image && (await service.ensureArt(g.key))) changed = true;
      if (changed) reload();
    })();
  }, [active, all, service, reload]);
  const storage = useStorage(all);
  const arts = useMemo(() => Object.fromEntries((all ?? []).flatMap((g) => (g.art?.image ? [[g.key, g.art.image]] : []))), [all]);
  const artUrls = useLocalUrls(arts);

  const open = async (guide: SavedGuide, pos?: Position) => {
    setErr('');
    try {
      if (pos) await service.savePosition(guide.key, pos);
      setMenuKey(null);
      await onOpenGuide(guide.ref);
    } catch (e) { setErr(String((e as Error).message ?? e)); }
    reload();
  };

  const games = (all ?? []).filter((g) => matchesGame(g.title, filter) && !(hideFinished && g.finished));
  const guides = (all ?? []).flatMap((g) => g.guides);
  const pct = storage && storage.quota > 0 ? storage.usage / storage.quota : 0;
  const menuGame = all?.find((g) => g.key === menuKey);

  return (
    <main className="screen home" hidden={!active}>
      <header className="home-bar drift">
        <h1>Guide Shelf</h1>
        {all && all.length > 0 && (
          <>
            <div className="field">
              <Icon name="search" />
              <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter games" aria-label="Filter games" />
            </div>
            <label className="switch-label"><Switch checked={hideFinished} onChange={setHideFinished} label="Hide finished" />Hide finished</label>
          </>
        )}
        <button className="icon-btn" onClick={onSettings} aria-label="Settings"><Icon name="settings" /></button>
      </header>
      {all && all.length > 0 && (
        <>
          <p className="row-meta">
            {guides.length} guide{guides.length === 1 ? '' : 's'}, {fmt(guides.reduce((n, g) => n + g.bytes, 0))}
            {storage && storage.quota > 0 && <> · {fmt(storage.usage)} of {fmt(storage.quota)} ({Math.round(pct * 100)}%)</>}
            {storage?.persisted === false && <> · not protected from automatic clearing</>}
          </p>
          {storage && storage.quota > 0 && <div className={`meter${pct >= WARN_AT ? ' warn' : ''}`}><div style={{ width: `${Math.max(1, pct * 100)}%` }} /></div>}
          {pct >= WARN_AT && <div className="notice warn"><Icon name="warning" /><div><b>Storage is over {Math.round(WARN_AT * 100)}% full.</b> Nothing is deleted automatically; free space from a game's menu.</div></div>}
        </>
      )}
      <Notice err={err} />
      {all?.length === 0 && <Empty icon="menu_book" title="No games yet">Tap Add Game to find a guide. It is saved here for offline reading.</Empty>}
      {all && all.length > 0 && games.length === 0 && <Empty icon="filter_list_off" title="No saved games match" />}
      <div className="grid">
        {games.map((g) => <GameTile key={g.key} game={g} artUrl={artUrls.get(g.key)} onOpen={() => open(resumeGuide(g))} onMenu={() => setMenuKey(g.key)} />)}
      </div>
      <button className="fab drift" onClick={onAdd}><Icon name="add" />Add Game</button>
      {menuGame && <GameMenu game={menuGame} service={service} onOpen={open} onChanged={reload} onClose={() => setMenuKey(null)} />}
    </main>
  );
}

import { Achievements } from './Achievements';
import { PanelMenu } from './OverlayUi';
import { type ContentService, type GuideRef, HubError, type HubGuides, type LibraryGame, type RetroAchievementsClient, type SavedGuide, type SavedAsset, gameKey, guideKey, isPokemon, matchesGame, resumeGuide, reconnectHub, PARSER_STAMPS } from '@wutdo/core';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Downloads } from './Downloads';
import { GameMenu } from './GameMenu';
import { useHubState } from './hubLink';
import { Icon } from './Icon';
import { onForeground } from './lifecycle';
import { type Position, useLocalUrls } from './position';
import pokedexIcon from './pokedex-icon.svg';
import rommLogo from './romm-logo.svg';
import type { HomeSort } from './settings';
import { SourceIcon } from './SourceIcon';
import { useStretch } from './stretch';
import { Empty, MenuButton, Notice, ProgressMeter, Toast, fmt, progressLabel, useDownloads, useSyncing } from './ui';

export const TileArt = ({ url, name, children }: { url?: string; name?: string; children?: ReactNode }) => (
  <span className="art">{url ? <img src={url} alt="" draggable={false} /> : <span className="name">{name}</span>}{children}</span>
);

type Source = { id: string; name: string };
const SourceIcons = ({ sources }: { sources: Source[] }) => <span className="sources">{sources.map(({ id, name }) => <SourceIcon key={id} id={id} label={name} />)}</span>;

/** `onHub`: one of its guides is also on the hub. `sources`: the guide sites of the game's guides, so two copies of a game from different sites tell apart. */
function GameTile({ game, sources, artUrl, matching, onHub, outdated, syncing, onOpen, onMenu }: { game: LibraryGame; sources: Source[]; artUrl?: string; matching: boolean; onHub: boolean; outdated: boolean; syncing: boolean; onOpen: () => void; onMenu: () => void }) {
  const [state, label] = syncing ? [' syncing', 'Syncing'] : outdated ? [' update', 'Update available'] : ['', 'On the hub'];
  const hub = (onHub || syncing) && <span className={`badge-hub${state}`} title={label}><Icon name={syncing ? 'sync' : outdated ? 'cloud_download' : 'cloud'} /></span>;
  return (
    <div className={`tile${artUrl ? '' : ' blank'}${game.finished ? ' finished' : ''}`} onContextMenu={(e) => { e.preventDefault(); onMenu(); }} data-game={game.key}>
      <button className="tile-main" onClick={onOpen} aria-label={`Open ${game.title}`}>
        <TileArt url={artUrl} name={game.title}>{game.guides.some((g) => !g.lastReadAt) && <span className="badge-new">New</span>}{matching && <span className="spinner art-busy" aria-label="Finding art" />}</TileArt>
        <span className="meta"><b>{game.title}</b>{game.platform && <small className="platform">{game.platform}</small>}<SourceIcons sources={sources} /></span>
      </button>
      {game.pinned && <span className="badge-pin" title="Pinned"><Icon name="push_pin" /></span>}
      {game.finished && <span className="badge-done" title="Finished"><Icon name="check" /></span>}
      {hub}
      <button className="more" onClick={onMenu} aria-label={`${game.title} menu`}><Icon name="more_vert" /></button>
    </div>
  );
}

/** A guide the hub has and this device does not: tap downloads it from the hub. Art is RomM's, fetched on this device. `offline`: listed from memory, greyed. */
function HubTile({ guide, source, artUrl, offline, checking, onTap }: { guide: GuideRef; source: Source; artUrl?: string; offline: boolean; checking: boolean; onTap: () => void }) {
  return (
    <div className={`tile offered${artUrl ? '' : ' blank'}${offline ? ' offline' : ''}`} data-game={gameKey(guide)}>
      <button className="tile-main" onClick={onTap} aria-label={`Download ${guide.title} from the hub`}>
        <TileArt url={artUrl} name={guide.gameTitle}>{checking && <span className="spinner art-busy" aria-label="Connecting to hub" />}</TileArt>
        <span className="meta"><b>{guide.gameTitle ?? guide.title}</b>{guide.platform && <small className="platform">{guide.platform}</small>}<SourceIcons sources={[source]} /></span>
      </button>
    </div>
  );
}

/** Timeouts and refused connections mean the hub is unreachable; anything else is the hub answering with a problem. */
const hubMessage = (e: unknown) => (e instanceof HubError ? (['timed out', 'no connection'].includes(e.message) ? `Can't reach the hub (${e.message}).` : `The hub said: ${e.message}.`) : String((e as Error).message ?? e));

const SORTS: Record<HomeSort, { icon: string; label: string; next: HomeSort }> = {
  recent: { icon: 'schedule', label: 'Recent', next: 'title' },
  title: { icon: 'sort_by_alpha', label: 'A-Z', next: 'recent' },
};
const NO_GUIDES: GuideRef[] = [];
const byTitle = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });

/**
 * Home: the offline games as a grid of cards (pinned first, then most recently read or A-Z). Tap resumes the game's last guide;
 * long-press or the overflow button opens its menu. Art is filled in lazily, one game at a time: RomM's when it has the game,
 * else scraped from a guide site.
 */
export function Home({ service, active, shown, onOpenGuide, onAdd, onSettings, onRomm, onDex, ra, sort, onSort }: {
  service: ContentService;
  /** False while another screen covers home; reloads the list each time it returns. */
  active: boolean;
  /** Stays true under an overlay, which shows home blurred through it. */
  shown: boolean;
  onOpenGuide: (ref: GuideRef) => Promise<void>;
  onAdd: () => void;
  onSettings: () => void;
  /** Opens the RomM library; unset when RomM is not configured. */
  onRomm?: () => void;
  /** `title`: the game to show it for. */
  onDex: (title?: string) => void;
  /** Set when a RetroAchievements login is entered. */
  ra?: RetroAchievementsClient;
  sort: HomeSort;
  onSort: (sort: HomeSort) => void;
}) {
  const [all, setAll] = useState<LibraryGame[] | null>(null);
  const [filter, setFilter] = useState('');
  const [filtering, setFiltering] = useState(false);
  const [menuKey, setMenuKey] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [raKey, setRaKey] = useState<string | null>(null);
  const [showDownloads, setShowDownloads] = useState(false);
  const reload = useCallback(() => { service.libraryGames().then(setAll); }, [service]);
  const downloads = useDownloads(service);
  const downloading = downloads.current;
  const syncing = useSyncing(service);
  const synced = syncing.size === 0;
  useEffect(() => { if (active) reload(); }, [active, reload, downloading?.ref.id, synced]);
  const hubStatus = useHubState();
  const hubUp = hubStatus === 'up';
  useEffect(() => {
    if (!active) return;
    const sync = () => void service.sync.syncAll();
    sync();
    window.addEventListener('online', sync);
    const remove = onForeground(sync);
    return () => { window.removeEventListener('online', sync); remove(); };
  }, [active, service, hubUp]);
  const [hubList, setHubList] = useState<HubGuides>();
  const [hubErr, setHubErr] = useState<unknown>();
  const [hubArts, setHubArts] = useState<Record<string, SavedAsset>>({});
  const [checking, setChecking] = useState('');
  const [toast, setToast] = useState('');
  const hubGuides = hubList?.notSaved ?? NO_GUIDES;
  const hubOther = hubList?.otherParser ?? 0;
  /** Resolves to what went wrong, undefined when the hub answered. */
  const loadHub = useCallback(async (): Promise<unknown> => {
    if (!service.hasHub) { setHubList(undefined); setHubErr(undefined); return; }
    try {
      setHubList(await service.hubGuides());
      setHubErr(undefined);
    } catch (e) {
      setHubList(await service.keptHubGuides());
      setHubErr(e);
      return e;
    }
  }, [service]);
  useEffect(() => { void service.keptHubGuides().then((kept) => setHubList((shown) => shown ?? kept)); }, [service]);
  const savedKeys = all?.flatMap((g) => g.guides.map((guide) => guide.key)).sort().join();
  useEffect(() => { if (active && savedKeys !== undefined) void loadHub(); }, [active, loadHub, savedKeys, hubUp]);
  const reconnect = async () => {
    reconnectHub();
    const failure = await loadHub();
    setToast(failure ? `Cannot connect to hub. (${failure instanceof HubError ? failure.message : 'bad response'})` : 'Connected to hub.');
  };
  const down = service.hasHub && hubStatus === 'down';
  const tapHub = async (guide: GuideRef) => {
    setToast('');
    setChecking(guideKey(guide));
    const failure = await loadHub();
    setChecking('');
    if (failure) setToast(`Cannot connect to hub. (${failure instanceof HubError ? failure.message : 'bad response'})`);
    else void service.enqueue(guide, { fromHub: true });
  };
  useEffect(() => {
    let stale = false;
    (async () => {
      // Saved covers first: a RomM search that hangs away from home must not hold them back.
      for (const find of [(guide: GuideRef) => service.keptHubCover(guide), (guide: GuideRef) => service.hubCover(guide)]) {
        for (const guide of hubGuides) {
          const cover = await find(guide);
          if (stale) return;
          if (cover) setHubArts((arts) => ({ ...arts, [gameKey(guide)]: cover }));
        }
      }
    })();
    return () => { stale = true; };
  }, [hubGuides, service]);
  const hubArtUrls = useLocalUrls(hubArts);
  const [matching, setMatching] = useState<string | null>(null);
  useEffect(() => {
    if (!active || !all) return;
    let changed = false, stale = false;
    (async () => {
      for (const g of all) {
        if (stale) return;
        if (service.wantsArt(g)) {
          setMatching(g.key);
          if (await service.ensureArt(g.key)) { changed = true; continue; }
        }
        if (g.art?.image && !g.art.small) { await service.shrinkSavedArt(g.key); changed = true; }
      }
      if (stale) return;
      setMatching(null);
      if (changed) reload();
    })();
    return () => { stale = true; };
  }, [active, all, service, reload]);
  const arts = useMemo(() => Object.fromEntries((all ?? []).flatMap((g) => (g.art?.image ? [[g.key, g.art.image]] : []))), [all]);
  const artUrls = useLocalUrls(arts);

  const open = async (guide: SavedGuide, pos?: Position) => {
    setErr('');
    try {
      if (pos) await service.savePosition(guide.key, pos);
      setMenuKey(null);
      await onOpenGuide(guide.ref);
    } catch (e) { setErr(String((e as Error).message ?? e)); }
  };

  const games = (all ?? []).filter((g) => matchesGame(g.title, filter));
  if (sort === 'title') games.sort((a, b) => Number(b.pinned) - Number(a.pinned) || byTitle(a.title, b.title));
  const offered = sort === 'title' ? [...hubGuides].sort((a, b) => byTitle(a.gameTitle ?? a.title, b.gameTitle ?? b.title)) : hubGuides;
  const completed = games.filter((g) => g.finished);
  /** Saved by older parser code than this app's, with a copy on the hub from this code. */
  const outdated = (guide: SavedGuide) => hubUp && !!hubList?.saved.has(guide.key) && guide.parser !== PARSER_STAMPS[guide.ref.provider];
  const tile = (g: LibraryGame) => <GameTile key={g.key} game={g} sources={[...new Set(g.guides.map((guide) => guide.ref.provider))].map(source)} artUrl={artUrls(g.key)} matching={matching === g.key} onHub={g.guides.some((guide) => hubList?.saved.has(guide.key))} outdated={g.guides.some(outdated)} syncing={g.guides.some((guide) => syncing.has(guide.key))} onOpen={() => open(resumeGuide(g))} onMenu={() => setMenuKey(g.key)} />;
  const guides = (all ?? []).flatMap((g) => g.guides);
  const updates = guides.filter(outdated);
  const updateAll = () => void Promise.all(updates.map((g) => service.enqueue(g.ref, { refresh: true, fromHub: true }))).then(reload);
  const source = (id: string): Source => service.sources().find((known) => known.id === id) ?? { id, name: id };
  const menuGame = all?.find((g) => g.key === menuKey);
  const raGame = all?.find((g) => g.key === raKey);
  const content = useRef<HTMLDivElement>(null);
  useStretch(content, active && !menuGame && !raGame && !showDownloads);

  return (
    <main className="home" hidden={!shown} inert={!active}>
      <header className="app-bar">
        {filtering ? (
          <div className="field">
            <Icon name="search" />
            <input autoFocus type="search" value={filter} onChange={(e) => setFilter(e.target.value)} onBlur={() => { if (!filter) setFiltering(false); }} placeholder="Filter games" aria-label="Filter games" />
            <button className="icon-btn" onClick={() => { setFilter(''); setFiltering(false); }} aria-label="Close filter"><Icon name="close" /></button>
          </div>
        ) : (
          <>
            <Icon name="wutdo_logo" />
            <h1>WutDo</h1>
            {all && all.length > 0 && <span className="sub">{guides.length} guide{guides.length === 1 ? '' : 's'}</span>}
            <span className="spacer" />
            {all && all.length > 0 && <button className="icon-btn" onClick={() => setFiltering(true)} aria-label="Filter games"><Icon name="search" /></button>}
            {all && all.length > 0 && <button className="icon-btn" onClick={() => onSort(SORTS[sort].next)} aria-label={`Sort: ${SORTS[sort].label}`} title={`Sort: ${SORTS[sort].label}`}><Icon name={SORTS[sort].icon} /></button>}
          </>
        )}
        <MenuButton icon="grid_view" label="Tools" alert={down ? 'Hub unreachable' : undefined} actions={[
          { image: pokedexIcon, label: 'Offline Pokédex', onPick: onDex },
          ...(onRomm ? [{ image: rommLogo, label: 'Browse Library', onPick: onRomm }] : []),
          ...(down ? [{ icon: 'dns', label: 'Reconnect to Hub', onPick: () => void reconnect() }] : []),
          ...(updates.length ? [{ icon: 'cloud_download', label: 'Refresh Guides from Hub', onPick: updateAll }] : []),
        ]} />
        <PanelMenu />
        <button className="icon-btn" onClick={onSettings} aria-label="Settings"><Icon name="settings" /></button>
      </header>
      <div ref={content}>
      <Notice err={err} />
      {all?.length === 0 && <Empty icon="wutdo_logo" title="No games yet">Tap Add Game to find a guide.</Empty>}
      {all && all.length > 0 && games.length === 0 && <Empty icon="filter_list_off" title="No saved games match" />}
      <div className="grid">
        {games.filter((g) => !g.finished).map(tile)}
      </div>
      {completed.length > 0 && (
        <section aria-label="Completed">
          <h2 className="section-title">Completed</h2>
          <div className="grid">
            {completed.map(tile)}
          </div>
        </section>
      )}
      {(hubGuides.length > 0 || (!!hubErr && hubStatus !== 'offline') || hubOther > 0) && (
        <section aria-label="Available on the Hub">
          <h2 className="section-title">Available on the Hub</h2>
          <Notice err={hubErr && !hubGuides.length && hubStatus !== 'offline' ? hubMessage(hubErr) : ''} onRetry={() => void reconnect()} />
          {hubOther > 0 && <p className="note">{hubOther} hub {hubOther === 1 ? 'guide was' : 'guides were'} made by another app version and {hubOther === 1 ? 'is' : 'are'} hidden. Update the app on all devices.</p>}
          <div className="grid">
            {offered.map((g) => <HubTile key={guideKey(g)} guide={g} source={source(g.provider)} artUrl={hubArtUrls(gameKey(g))} offline={!!hubErr} checking={checking === guideKey(g)} onTap={() => void tapHub(g)} />)}
          </div>
        </section>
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
      <Toast message={toast} onDone={() => setToast('')} />
      {showDownloads && <Downloads service={service} onAdd={() => { setShowDownloads(false); onAdd(); }} onClose={() => setShowDownloads(false)} />}
      {/* Unmounted, not closed, under the Pokédex, so Back returns to it. */}
      {menuGame && shown && <GameMenu game={menuGame} service={service} updates={menuGame.guides.filter(outdated)} onOpen={open} onDex={isPokemon(menuGame.title) ? () => onDex(menuGame.title) : undefined} onAchievements={ra && (() => { setMenuKey(null); setRaKey(menuGame.key); })} onChanged={reload} onClose={() => setMenuKey(null)} />}
      {ra && raGame && <Achievements game={raGame} service={service} client={ra} onOpen={(guide) => { setRaKey(null); void open(guide); }} onChanged={reload} onClose={() => setRaKey(null)} />}
    </main>
  );
}

import { Capacitor } from '@capacitor/core';
import { ContentService, type GuideOptions, type GuideRef, HubArchives, HubFirstHttpClient, HubSync, type ProviderId, ProxyHttpClient, type RommRom, type SavedGuide, type ViewDoc, createProviders, bulbapediaSpecies, dexGameFor, gameKey, guideKey, isPokemon, setHubOffline } from '@wutdo/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { IdleDim, useBurnInShift } from './burnin';
import { hubAiConfig } from './ai';
import { createDeviceHttp, log } from './deviceHttp';
import { Login } from './hub/Login';
import { type HubCredentials, type HubFeatures, hosted, hubAddress, useHubGrant } from './hubLink';
import { Home } from './Home';
import { libretroCoverArt } from './boxart';
import { GAMES, IndexedDbGuideStore, IndexedDbRecordStore, IndexedDbStateStore, NOTES, embeddings, localEmbeddings, migrateLegacyData } from './idbStore';
import { onBackground } from './lifecycle';
import { useOverlayLook } from './OverlayUi';
import { hubRaClient, raClient, raConfigured, raCoverArt } from './ra';
import { Reader } from './Reader';
import { RommBrowser } from './RommBrowser';
import { hubRommClient, rommClient, rommConfigured, rommCoverArt } from './romm';
import { Search } from './Search';
import { recompressImage, shrinkArt } from './thumb';
import { watchDownloads } from './downloadNotice';
import { Pokedex } from './Pokedex';
import { PAGES, SettingsPage, type SettingsView } from './SettingsScreen';
import { type HubAccounts, useSettings } from './settings';
import { hubSteamGridDbClient, steamGridDbClient, steamGridDbCoverArt } from './steamGridDb';
import { useApplyTheme } from './theme';
import { animationDone, slide, transition } from './transition';
import { TopBar } from './ui';
import { onBack } from './back';

interface Open { ref: GuideRef; doc: ViewDoc; saved?: SavedGuide }
type View = 'home' | 'add' | 'romm' | 'dex' | SettingsView;
/** Screens that lie over home, which keeps its scroll position underneath. */
const isSettings = (v: View): v is SettingsView => v !== 'home' && v !== 'add' && v !== 'romm' && v !== 'dex';
const isOverlay = (v: View) => v === 'romm' || isSettings(v);

const tileArt = (ref: GuideRef) => document.querySelector(`[data-game="${CSS.escape(gameKey(ref))}"] .art`);

export function App() {
  const [stored, setSettings] = useSettings();
  // Before any effect runs, the children's included.
  setHubOffline(stored.offlineMode);
  // A browser has no system accent, so Material You falls back to the custom color.
  const base = hosted && stored.palette === 'dynamic' ? { ...stored, palette: 'custom' as const } : stored;
  const hub = useMemo(() => hubAddress(stored), [stored.serverUrl, stored.serverApiKey]);
  const { grant: features, reload: reloadFeatures } = useHubGrant<HubFeatures>(hosted ? hub : undefined, '/session');
  // Credentials only ever travel over https; the hub refuses to send them otherwise.
  const { grant: credentials } = useHubGrant<HubCredentials>(!hosted && hub?.url.startsWith('https://') ? hub : undefined, '/credentials');
  const fromHub = useMemo<HubAccounts>(() => {
    if (hosted) return hub && features?.ai ? { ai: hubAiConfig(hub, features.embeddingModel) } : {};
    // A blank key would read as not set up.
    return credentials?.ai ? { ...credentials, ai: { ...credentials.ai, apiKey: credentials.ai.apiKey || 'noop', hub } } : credentials ?? {};
  }, [features, credentials, hub]);
  const settings = hosted || base.hubCredentials ? { ...base, ...fromHub, ...(base.ownAi && { ai: base.ai }) } : base;
  useApplyTheme(settings);
  useBurnInShift();
  const [view, setView] = useState<View>('home');
  const [open, setOpen] = useState<Open | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { migrateLegacyData().then(() => setReady(true)); }, []);
  const returnY = useRef(0);
  const fetchMode = Capacitor.isNativePlatform() ? settings.fetchMode : 'server';
  const http = useMemo(() => {
    const server = hosted ? new ProxyHttpClient('') : new ProxyHttpClient(settings.serverUrl, settings.serverApiKey);
    if (fetchMode === 'server') return server;
    return fetchMode === 'auto' && settings.serverUrl ? new HubFirstHttpClient(server, createDeviceHttp(), log) : createDeviceHttp();
  }, [settings.serverUrl, settings.serverApiKey, fetchMode]);
  const hubRomm = features?.romm, hubRa = features?.ra, hubSgdb = features?.sgdb;
  const romm = useMemo(() => (hub && hubRomm ? hubRommClient(hub) : rommConfigured(settings) ? rommClient(settings.romm.url, settings.romm.token) : undefined), [settings.romm.url, settings.romm.token, hub, hubRomm]);
  const ra = useMemo(() => (hub && hubRa ? hubRaClient(hub) : raConfigured(settings) ? raClient(settings.ra) : undefined), [settings.ra, hub, hubRa]);
  const sgdb = useMemo(() => (hub && hubSgdb ? hubSteamGridDbClient(hub) : settings.sgdb.apiKey ? steamGridDbClient(settings.sgdb.apiKey) : undefined), [settings.sgdb.apiKey, hub, hubSgdb]);
  const service = useMemo(() => new ContentService(createProviders(http), new IndexedDbGuideStore(), {
    http, // also saves guide images
    games: new IndexedDbRecordStore(GAMES),
    notes: new IndexedDbRecordStore(NOTES),
    coverArt: romm && rommCoverArt(romm),
    libretroArt: libretroCoverArt,
    steamGridArt: sgdb && steamGridDbCoverArt(sgdb),
    fallbackArt: ra && raCoverArt(ra),
    hub: hub && new HubArchives(hub.url, hub.key),
    sync: hub && new HubSync(hub.url, hub.key),
    syncRecords: new IndexedDbStateStore('sync:'),
    hubCovers: new IndexedDbStateStore('cover:'),
    hubLists: new IndexedDbStateStore('hublist:'),
    shrinkArt,
    assetLimits: { recompress: recompressImage },
    embeddings,
    localEmbeddings,
    log,
    hubFirst: fetchMode !== 'device',
    confirmHubFallback: http instanceof HubFirstHttpClient ? async (reason) => confirm(`Hub is unreachable (${reason}). Download on-device?`) : undefined,
  }), [http, romm, ra, sgdb, hub, fetchMode]);
  useEffect(() => service.setArtOff(settings.artOff), [service, settings.artOff]);
  useEffect(() => watchDownloads(service), [service]);
  const sources = service.sources();
  useEffect(() => onBackground(() => service.sync.pause()), [service]);
  const signedIn = hosted && !!features;
  useEffect(() => { if (signedIn) void navigator.storage?.persist?.(); }, [signedIn]);
  /** Add Game opened from the RomM browser: back returns there, and the browser stays mounted underneath. */
  const [addFrom, setAddFrom] = useState<{ pid: ProviderId; rom: RommRom } | null>(null);
  const [rommOpen, setRommOpen] = useState(false);
  const parent = (v: View): View => (v === 'add' && addFrom ? 'romm' : isSettings(v) ? PAGES[v].parent : 'home');

  /** `tile` is what the screen shrinks into when it closes. */
  const go = (to: View, tile?: () => Element | null) => {
    const show = () => {
      setView(to);
      if (to === 'romm') setRommOpen(true);
      if (to === 'home') { setRommOpen(false); setAddFrom(null); }
      if (to === 'add' || view === 'add' || to === 'dex' || view === 'dex') window.scrollTo(0, 0);
    };
    const back = to === parent(view) || to === 'home';
    if ((view === 'home' && to === 'add') || (view === 'add' && to === 'home')) tile ??= () => document.querySelector('.fab');
    if (isSettings(view) && isSettings(to)) slide(back ? 'back' : 'forward', show, () => document.querySelector('.settings-page'));
    else if (tile || isOverlay(to) || isOverlay(view)) transition(back ? 'close' : 'open', show, tile);
    else show();
  };
  const searchFromRomm = (pid: ProviderId, rom: RommRom) => { setAddFrom({ pid, rom }); go('add'); };
  // Back from a sub-screen goes to its parent. At home (and in the reader, RomM browser and Pokédex, which handle their own) the system default applies.
  const subScreen = view !== 'home' && view !== 'romm' && view !== 'dex' && !open;
  useEffect(() => {
    if (!subScreen) return;
    return onBack(() => go(parent(view)));
  }, [subScreen, view, addFrom]);

  const openGuide = async (ref: GuideRef, opts?: GuideOptions) => {
    const { doc, saved } = await service.openGuide(ref, opts);
    returnY.current = window.scrollY;
    await transition('open', () => { window.scrollTo(0, 0); setOpen({ ref, doc, saved }); }, () => tileArt(ref)); // the reader restores its place as it mounts, so scroll first
  };
  const closeGuide = () => transition('close', () => { flushSync(() => setOpen(null)); window.scrollTo(0, returnY.current); }, () => tileArt(open!.ref));

  useOverlayLook(service, open ? guideKey(open.ref) : undefined, settings);
  const openTitle = open && (open.ref.gameTitle ?? open.ref.title);
  const pokemon = openTitle && isPokemon(openTitle) ? { game: dexGameFor(openTitle), species: open.ref.provider === 'bulbapedia' ? bulbapediaSpecies : undefined } : undefined;
  const openDex = (title?: string) => {
    const dexGame = title && dexGameFor(title);
    if (dexGame) setSettings((s) => ({ ...s, dexGame }));
    go('dex');
  };

  if (!ready || (hosted && features === undefined)) return null;
  if (hosted && !features) return <Login onIn={reloadFeatures} />;
  return (
    <>
      {open && <Reader service={service} doc={open.doc} saved={open.saved} title={open.ref.title} guideKey={guideKey(open.ref)} settings={settings} pokemon={pokemon} setSettings={(next) => setSettings({ ...next, romm: stored.romm, ra: stored.ra, ai: stored.ai })} onAiSettings={hosted ? undefined : async () => { await closeGuide(); await animationDone; go('aiProviders'); }} onBack={closeGuide} />}
      <div className="shell" hidden={!!open}>
        <Home service={service} active={view === 'home' && !open} shown={view !== 'add' && view !== 'dex'} onOpenGuide={openGuide} onAdd={() => go('add')} onSettings={() => go('settings')} onRomm={romm && (() => go('romm'))} onDex={openDex} ra={ra} sort={settings.homeSort} onSort={(homeSort) => setSettings((s) => ({ ...s, homeSort }))} />
        {view === 'add' && <><TopBar title="Add Game" onBack={() => go(parent('add'))} /><Search service={service} sources={sources} onOpen={openGuide} initial={addFrom ?? undefined} library={romm} onQueued={() => go('home', () => document.querySelector('.fab'))} /></>}
        {view === 'dex' && <Pokedex settings={settings} gameId={settings.dexGame} onGame={(dexGame) => setSettings((s) => ({ ...s, dexGame }))} onClose={() => go('home')} />}
        {romm && rommOpen && <RommBrowser client={romm} shown={view === 'romm'} sources={sources} onSearch={searchFromRomm} onClose={() => go('home')} />}
        {isSettings(view) && <div key={view} className="overlay glass"><div className="settings-page"><SettingsPage view={view} service={service} settings={base} setSettings={setSettings} hubAccounts={fromHub} onSignOut={reloadFeatures} onOpen={go} onBack={() => go(parent(view))} /></div></div>}
      </div>
      <IdleDim seconds={settings.dimSec} />
    </>
  );
}

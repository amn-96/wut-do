import { Capacitor } from '@capacitor/core';
import { ContentService, type GuideOptions, type GuideRef, HubArchives, HubFirstHttpClient, HubSync, type ProviderId, ProxyHttpClient, type SavedGuide, type ViewDoc, createProviders, gameKey, guideKey } from '@wutdo/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { IdleDim, useBurnInShift } from './burnin';
import { createDeviceHttp, log } from './deviceHttp';
import { Home } from './Home';
import { GAMES, IndexedDbGuideStore, IndexedDbRecordStore, IndexedDbSyncStore, NOTES, migrateLegacyData } from './idbStore';
import { onBackground } from './lifecycle';
import { raClient, raConfigured, raCoverArt } from './ra';
import { Reader } from './Reader';
import { RommBrowser } from './RommBrowser';
import { rommClient, rommConfigured, rommCoverArt } from './romm';
import { Search } from './Search';
import { SettingsPage, type SettingsView } from './SettingsScreen';
import { useSettings } from './settings';
import { useApplyTheme } from './theme';
import { transition } from './transition';
import { TopBar } from './ui';
import { onBack } from './back';

interface Open { ref: GuideRef; doc: ViewDoc; saved?: SavedGuide }
type View = 'home' | 'add' | 'romm' | SettingsView;
/** Screens that lie over home, which keeps its scroll position underneath. */
const isSettings = (v: View): v is SettingsView => v !== 'home' && v !== 'add' && v !== 'romm';
const isOverlay = (v: View) => v === 'romm' || isSettings(v);

const tileArt = (ref: GuideRef) => document.querySelector(`[data-game="${CSS.escape(gameKey(ref))}"] .art`);

export function App() {
  const [settings, setSettings] = useSettings();
  useApplyTheme(settings);
  useBurnInShift();
  const [view, setView] = useState<View>('home');
  const [open, setOpen] = useState<Open | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { migrateLegacyData().then(() => setReady(true)); }, []);
  const returnY = useRef(0);
  const fetchMode = Capacitor.isNativePlatform() ? settings.fetchMode : 'server';
  const http = useMemo(() => {
    const server = new ProxyHttpClient(settings.serverUrl, settings.serverApiKey);
    if (fetchMode === 'server') return server;
    return fetchMode === 'auto' && settings.serverUrl ? new HubFirstHttpClient(server, createDeviceHttp(), log) : createDeviceHttp();
  }, [settings.serverUrl, settings.serverApiKey, fetchMode]);
  const romm = useMemo(() => (rommConfigured(settings) ? rommClient(settings.romm.url, settings.romm.token) : undefined), [settings.romm.url, settings.romm.token]);
  const ra = useMemo(() => (raConfigured(settings) ? raClient(settings.ra) : undefined), [settings.ra]);
  const service = useMemo(() => new ContentService(createProviders(http), new IndexedDbGuideStore(), {
    http, // also saves guide images
    games: new IndexedDbRecordStore(GAMES),
    notes: new IndexedDbRecordStore(NOTES),
    coverArt: romm && rommCoverArt(romm),
    fallbackArt: ra && raCoverArt(ra),
    hub: settings.serverUrl && settings.serverApiKey ? new HubArchives(settings.serverUrl, settings.serverApiKey) : undefined,
    sync: settings.serverUrl && settings.serverApiKey ? new HubSync(settings.serverUrl, settings.serverApiKey) : undefined,
    syncRecords: new IndexedDbSyncStore(),
    log,
    hubFirst: fetchMode !== 'device',
    confirmHubFallback: http instanceof HubFirstHttpClient ? async (reason) => {
      const onDevice = confirm(`Hub is unreachable (${reason}). Download on-device?`);
      if (onDevice) http.hubDown();
      return onDevice;
    } : undefined,
  }), [http, romm, ra, settings.serverUrl, settings.serverApiKey, fetchMode]);
  useEffect(() => onBackground(() => service.sync.pause()), [service]);
  /** Add Game opened from the RomM browser: back returns there, and the browser stays mounted underneath. */
  const [addFrom, setAddFrom] = useState<{ pid: ProviderId; query: string } | null>(null);
  const [rommOpen, setRommOpen] = useState(false);
  const parent = (v: View): View => (v === 'aiPrompts' ? 'hub' : v === 'add' && addFrom ? 'romm' : isSettings(v) && v !== 'settings' ? 'settings' : 'home');

  /** `tile` is what the screen shrinks into when it closes. */
  const go = (to: View, tile?: () => Element | null) => {
    const show = () => {
      setView(to);
      if (to === 'romm') setRommOpen(true);
      if (to === 'home') { setRommOpen(false); setAddFrom(null); }
      if (to === 'add' || view === 'add') window.scrollTo(0, 0);
    };
    if (tile || isOverlay(to) || isOverlay(view)) transition(to === parent(view) || to === 'home' ? 'close' : 'open', show, tile);
    else show();
  };
  const searchFromRomm = (pid: ProviderId, query: string) => { setAddFrom({ pid, query }); go('add'); };
  // Back from a sub-screen goes to its parent. At home (and in the reader and RomM browser, which handle their own) the system default applies.
  const subScreen = view !== 'home' && view !== 'romm' && !open;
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

  if (!ready) return null;
  return (
    <>
      {open && <Reader service={service} doc={open.doc} saved={open.saved} title={open.ref.title} guideKey={guideKey(open.ref)} settings={settings} setSettings={setSettings} onBack={closeGuide} />}
      <div className="shell" hidden={!!open}>
        <Home service={service} active={view === 'home' && !open} shown={view !== 'add'} onOpenGuide={openGuide} onAdd={() => go('add')} onSettings={() => go('settings')} onRomm={romm && (() => go('romm'))} ra={ra} layout={settings.homeLayout} onLayout={(homeLayout) => setSettings((s) => ({ ...s, homeLayout }))} />
        {view === 'add' && <><TopBar title="Add Game" onBack={() => go(parent('add'))} /><Search service={service} onOpen={openGuide} initial={addFrom ?? undefined} library={romm} onQueued={() => go('home', () => document.querySelector('.fab'))} /></>}
        {romm && rommOpen && <RommBrowser client={romm} shown={view === 'romm'} sources={service.sources()} onSearch={searchFromRomm} onClose={() => go('home')} />}
        {isSettings(view) && <div key={view} className="overlay glass"><SettingsPage view={view} service={service} settings={settings} setSettings={setSettings} onOpen={go} onBack={() => go(parent(view))} /></div>}
      </div>
      <IdleDim seconds={settings.dimSec} />
    </>
  );
}

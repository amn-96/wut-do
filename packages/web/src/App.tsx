import { Capacitor } from '@capacitor/core';
import { ContentService, type GuideOptions, type GuideRef, HubArchives, HubFirstHttpClient, type ProviderId, ProxyHttpClient, type SavedGuide, type ViewDoc, createProviders, gameKey, guideKey } from '@wutdo/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { IdleDim, useBurnInShift } from './burnin';
import { createDeviceHttp, log } from './deviceHttp';
import { Home } from './Home';
import { GAMES, IndexedDbGuideStore, IndexedDbRecordStore, NOTES, migrateLegacyData } from './idbStore';
import { raClient, raConfigured } from './ra';
import { Reader } from './Reader';
import { RommBrowser } from './RommBrowser';
import { rommClient, rommConfigured, rommCoverArt } from './romm';
import { Search } from './Search';
import { AiPromptsPane, ConnectionsPane, SettingsPane } from './SettingsScreen';
import { useSettings } from './settings';
import { useApplyTheme } from './theme';
import { transition } from './transition';
import { TopBar } from './ui';
import { onBack } from './back';

interface Open { ref: GuideRef; doc: ViewDoc; saved?: SavedGuide }
type View = 'home' | 'add' | 'settings' | 'connections' | 'aiPrompts' | 'romm';
/** Screens that lie over home, which keeps its scroll position underneath. */
const OVERLAYS: View[] = ['settings', 'connections', 'aiPrompts', 'romm'];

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
    hub: settings.serverUrl && settings.serverApiKey ? new HubArchives(settings.serverUrl, settings.serverApiKey) : undefined,
    hubFirst: fetchMode !== 'device',
    confirmHubFallback: http instanceof HubFirstHttpClient ? async (reason) => {
      const onDevice = confirm(`Hub is unreachable (${reason}). Download on-device?`);
      if (onDevice) http.hubDown();
      return onDevice;
    } : undefined,
  }), [http, romm, settings.serverUrl, settings.serverApiKey, fetchMode]);
  /** Add Game opened from the RomM browser: back returns there, and the browser stays mounted underneath. */
  const [addFrom, setAddFrom] = useState<{ pid: ProviderId; query: string } | null>(null);
  const [rommOpen, setRommOpen] = useState(false);
  const parent = (v: View): View => (v === 'connections' || v === 'aiPrompts' ? 'settings' : v === 'add' && addFrom ? 'romm' : 'home');

  /** `tile` is what the screen shrinks into when it closes. */
  const go = (to: View, tile?: () => Element | null) => {
    const show = () => {
      setView(to);
      if (to === 'romm') setRommOpen(true);
      if (to === 'home') { setRommOpen(false); setAddFrom(null); }
      if (to === 'add' || view === 'add') window.scrollTo(0, 0);
    };
    if (tile || OVERLAYS.includes(to) || OVERLAYS.includes(view)) transition(to === parent(view) || to === 'home' ? 'close' : 'open', show, tile);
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
    const doc = await service.view(ref, opts);
    const saved = await service.savedGuide(guideKey(ref));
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
        {view === 'settings' && <div className="overlay glass"><SettingsPane service={service} settings={settings} setSettings={setSettings} onBack={() => go('home')} onConnections={() => go('connections')} onAiPrompts={() => go('aiPrompts')} /></div>}
        {view === 'aiPrompts' && <div className="overlay glass"><AiPromptsPane settings={settings} setSettings={setSettings} onBack={() => go('settings')} /></div>}
        {view === 'connections' && <div className="overlay glass"><ConnectionsPane settings={settings} setSettings={setSettings} onBack={() => go('settings')} /></div>}
      </div>
      <IdleDim seconds={settings.dimSec} />
    </>
  );
}

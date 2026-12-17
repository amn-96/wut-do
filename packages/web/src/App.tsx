import { App as AppPlugin } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ContentService, type FetchGuideOptions, type GuideRef, ProxyHttpClient, type SavedGuide, type ViewDoc, createProviders, gameKey, guideKey } from '@game-guide-duo/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { IdleDim, useBurnInShift } from './burnin';
import { createDeviceHttp } from './deviceHttp';
import { Home } from './Home';
import { IndexedDbGameStore, IndexedDbGuideStore, migrateLegacyData } from './idbStore';
import { Reader } from './Reader';
import { Search } from './Search';
import { SettingsPane } from './SettingsScreen';
import { useSettings } from './settings';
import { useApplyTheme } from './theme';
import { transition } from './transition';
import { TopBar } from './ui';

interface Open { ref: GuideRef; doc: ViewDoc; saved?: SavedGuide }
type View = 'home' | 'add' | 'settings';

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
  const http = useMemo(() => {
    const server = settings.serverUrl ? new ProxyHttpClient(settings.serverUrl, settings.serverApiKey) : undefined;
    return Capacitor.isNativePlatform() && settings.fetchMode === 'device' ? createDeviceHttp(server) : new ProxyHttpClient(settings.serverUrl, settings.serverApiKey);
  }, [settings.serverUrl, settings.serverApiKey, settings.fetchMode]);
  const service = useMemo(() => new ContentService(createProviders(http), new IndexedDbGuideStore(), { http, games: new IndexedDbGameStore() }), [http]); // http also saves guide images

  // Settings lies over home, which keeps its scroll position underneath.
  const go = (to: View) => {
    if (to === 'settings') transition('open', () => setView(to));
    else if (view === 'settings') transition('close', () => setView(to));
    else { setView(to); window.scrollTo(0, 0); }
  };
  // Back from Add Game / Settings goes home. At home (and in the reader, which handles its own) the system default applies.
  const subScreen = view !== 'home' && !open;
  useEffect(() => {
    if (!subScreen) return;
    const back = AppPlugin.addListener('backButton', () => go('home'));
    return () => { back.then((h) => h.remove()); };
  }, [subScreen]);

  const openGuide = async (ref: GuideRef, opts?: FetchGuideOptions) => {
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
        <Home service={service} active={view === 'home' && !open} shown={view !== 'add'} onOpenGuide={openGuide} onAdd={() => go('add')} onSettings={() => go('settings')} />
        {view === 'add' && <><TopBar title="Add Game" onBack={() => go('home')} /><Search service={service} onOpen={openGuide} /></>}
        {view === 'settings' && <div className="overlay glass"><SettingsPane service={service} settings={settings} setSettings={setSettings} onBack={() => go('home')} /></div>}
      </div>
      <IdleDim seconds={settings.dimSec} />
    </>
  );
}

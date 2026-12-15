import { App as AppPlugin } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { ContentService, type FetchGuideOptions, type GuideRef, ProxyHttpClient, type SavedGuide, type ViewDoc, createProviders, guideKey, toViewDoc } from '@guide-shelf/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { IdleDim, useBurnInShift } from './burnin';
import { createDeviceHttp } from './deviceHttp';
import { Home } from './Home';
import { IndexedDbGameStore, IndexedDbGuideStore, migrateLegacyData } from './idbStore';
import { Reader } from './Reader';
import { Search } from './Search';
import { SettingsPane } from './SettingsScreen';
import { useSettings } from './settings';
import { useApplyTheme } from './theme';
import { TopBar } from './ui';

interface Open { ref: GuideRef; doc: ViewDoc; saved?: SavedGuide }
type View = 'home' | 'add' | 'settings';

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

  const go = (to: View) => { setView(to); window.scrollTo(0, 0); };
  // Back from Add Game / Settings goes home. At home (and in the reader, which handles its own) the system default applies.
  const subScreen = view !== 'home' && !open;
  useEffect(() => {
    if (!subScreen) return;
    const back = AppPlugin.addListener('backButton', () => go('home'));
    return () => { back.then((h) => h.remove()); };
  }, [subScreen]);

  const openGuide = async (ref: GuideRef, opts?: FetchGuideOptions) => {
    const doc = toViewDoc(await service.getGuide(ref, opts));
    returnY.current = window.scrollY;
    window.scrollTo(0, 0);
    setOpen({ ref, doc, saved: await service.savedGuide(guideKey(ref)) });
  };
  const closeGuide = () => { setOpen(null); requestAnimationFrame(() => window.scrollTo(0, returnY.current)); };

  if (!ready) return null;
  return (
    <>
      {open && <Reader service={service} doc={open.doc} saved={open.saved} title={open.ref.title} guideKey={guideKey(open.ref)} settings={settings} setSettings={setSettings} onBack={closeGuide} />}
      <div className="shell" hidden={!!open}>
        <Home service={service} active={view === 'home'} onOpenGuide={openGuide} onAdd={() => go('add')} onSettings={() => go('settings')} />
        {view === 'add' && <><TopBar title="Add game" onBack={() => go('home')} /><Search service={service} onOpen={openGuide} /></>}
        {view === 'settings' && <><TopBar title="Settings" onBack={() => go('home')} /><SettingsPane service={service} settings={settings} setSettings={setSettings} /></>}
      </div>
      <IdleDim seconds={settings.dimSec} />
    </>
  );
}

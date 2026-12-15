import { ContentService, type FetchGuideOptions, type GuideRef, ProxyHttpClient, type SavedGuide, type ViewDoc, createProviders, guideKey, toViewDoc } from '@guide-shelf/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Achievements } from './Achievements';
import { Icon } from './Icon';
import { IndexedDbGameStore, IndexedDbGuideStore, migrateLegacyData } from './idbStore';
import { Library } from './Library';
import { Reader } from './Reader';
import { Search } from './Search';
import { SettingsPane } from './SettingsScreen';
import { useSettings } from './settings';
import { useApplyTheme } from './theme';

const TABS = [
  { id: 'search', label: 'Search', icon: 'search' },
  { id: 'library', label: 'Library', icon: 'collections_bookmark' },
  { id: 'achievements', label: 'Achievements', icon: 'emoji_events' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
] as const;

interface Open { ref: GuideRef; doc: ViewDoc; saved?: SavedGuide }

export function App() {
  const [settings, setSettings] = useSettings();
  useApplyTheme(settings);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('search');
  const [open, setOpen] = useState<Open | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { migrateLegacyData().then(() => setReady(true)); }, []);
  const returnY = useRef(0);
  const http = useMemo(() => new ProxyHttpClient(settings.serverUrl), [settings.serverUrl]);
  const service = useMemo(() => new ContentService(createProviders(http), new IndexedDbGuideStore(), { http, games: new IndexedDbGameStore() }), [http]); // http also saves guide images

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
        <nav className="rail" aria-label="Main">
          {TABS.map((t) => (
            <button key={t.id} aria-current={t.id === tab ? 'page' : undefined} onClick={() => { setTab(t.id); window.scrollTo(0, 0); }}>
              <span className="indicator"><Icon name={t.icon} /></span>{t.label}
            </button>
          ))}
        </nav>
        {tab === 'search' && <Search service={service} onOpen={openGuide} />}
        {tab === 'library' && <Library service={service} onOpen={openGuide} />}
        {tab === 'achievements' && <Achievements />}
        {tab === 'settings' && <SettingsPane service={service} settings={settings} setSettings={setSettings} />}
      </div>
    </>
  );
}

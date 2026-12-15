import { ContentService, type FetchGuideOptions, type GuideRef, ProxyHttpClient, type ViewDoc, createProviders, guideKey, toViewDoc } from '@guide-shelf/core';
import { useMemo, useRef, useState } from 'react';
import { Achievements } from './Achievements';
import { Icon } from './Icon';
import { IndexedDbGuideStore, IndexedDbShelfStore } from './idbStore';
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

interface Open { ref: GuideRef; doc: ViewDoc }

export function App() {
  const [settings, setSettings] = useSettings();
  useApplyTheme(settings);
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('search');
  const [open, setOpen] = useState<Open | null>(null);
  const returnY = useRef(0);
  const http = useMemo(() => new ProxyHttpClient(settings.serverUrl), [settings.serverUrl]);
  const service = useMemo(() => new ContentService(createProviders(http), new IndexedDbGuideStore(), { http, shelf: new IndexedDbShelfStore() }), [http]); // http also saves guide images

  const openGuide = async (ref: GuideRef, opts?: FetchGuideOptions) => {
    const doc = toViewDoc(await service.getGuide(ref, opts));
    returnY.current = window.scrollY;
    window.scrollTo(0, 0);
    setOpen({ ref, doc });
  };
  const closeGuide = () => { setOpen(null); requestAnimationFrame(() => window.scrollTo(0, returnY.current)); };

  return (
    <>
      {open && <Reader service={service} doc={open.doc} title={open.ref.title} guideKey={guideKey(open.ref)} settings={settings} setSettings={setSettings} onBack={closeGuide} />}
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

import { useState, useSyncExternalStore } from 'react';
import { Icon } from '../Icon';
import type { Settings } from '../settings';
import { Notice } from '../ui';
import { Archives } from './Archives';
import { type PrecacheJob, type Session, type Source, saveKey, savedKey, usePoll } from './api';
import { Browse } from './Browse';
import { Devices } from './Devices';
import { HubSettings } from './HubSettings';
import { Jobs } from './Jobs';
import { Status } from './Status';

const TABS = [
  { id: 'overview', label: 'Overview', icon: 'monitoring' },
  { id: 'guides', label: 'Guides', icon: 'menu_book' },
  { id: 'devices', label: 'Devices', icon: 'devices' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

const onHashChange = (notify: () => void) => { addEventListener('hashchange', notify); return () => removeEventListener('hashchange', notify); };

function Guides({ romm }: { romm: boolean }) {
  const jobs = usePoll<PrecacheJob[]>('/jobs', 2000);
  const sources = usePoll<Source[]>('/hub/sources', 600_000).value ?? [];
  return (
    <>
      <Browse jobs={jobs} sources={sources} />
      <Jobs jobs={jobs} />
      <Archives romm={romm} sources={sources} />
    </>
  );
}

/** Instance management, behind the admin key: a second gate on top of the login. The tab is the URL hash. */
export function Admin({ session, reload, settings, setSettings }: { session: Session; reload: () => Promise<void>; settings: Settings; setSettings: (s: Settings) => void }) {
  const [draft, setDraft] = useState('');
  const hash = useSyncExternalStore(onHashChange, () => location.hash.slice(1));
  const tab = TABS.find((known) => known.id === hash)?.id ?? 'overview';
  if (session.role !== 'admin') {
    return (
      <section className="card">
        <h2>Admin key</h2>
        {savedKey() && <Notice err="Key rejected" />}
        <form className="actions" onSubmit={(e) => { e.preventDefault(); saveKey(draft.trim()); setDraft(''); void reload(); }}>
          <label className="field"><Icon name="key" /><input type="password" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Admin key" /></label>
          <button className="filled" disabled={!draft.trim()}>Save</button>
        </form>
      </section>
    );
  }
  return (
    <>
      <nav className="tabs">
        {TABS.map((link) => <a key={link.id} href={`#${link.id}`} className={link.id === tab ? 'on' : ''} aria-current={link.id === tab ? 'page' : undefined}><Icon name={link.icon} />{link.label}</a>)}
      </nav>
      {tab === 'overview' && <Status />}
      {tab === 'guides' && <Guides romm={session.romm} />}
      {tab === 'devices' && <Devices />}
      {tab === 'settings' && <HubSettings session={session} settings={settings} setSettings={setSettings} onChangeKey={() => { saveKey(''); void reload(); }} />}
    </>
  );
}

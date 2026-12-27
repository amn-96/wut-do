import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { useSettings } from '../settings';
import { useApplyTheme } from '../theme';
import { AppearanceFields } from '../Appearance';
import { TopBar } from '../ui';
import { Admin } from './Admin';
import { api, saveKey } from './api';
import { HubReader } from './HubReader';
import { Jobs } from './Jobs';
import { Library } from './Library';
import { Login } from './Login';

const PAGES = [
  { path: '/app/', title: 'App', icon: 'menu_book' },
  { path: '/library', title: 'Library', icon: 'local_library' },
  { path: '/in-progress', title: 'In progress', icon: 'pending_actions' },
  { path: '/admin', title: 'Admin', icon: 'admin_panel_settings' },
];

/** The hub's web pages, chosen by path. A dashboard session (or a saved admin key) is needed for all of them. */
export function Hub() {
  const [stored, setSettings] = useSettings();
  // A browser has no system accent, so Material You falls back to the custom color.
  const settings = stored.palette === 'dynamic' ? { ...stored, palette: 'custom' as const } : stored;
  useApplyTheme(settings);
  const [appearance, setAppearance] = useState(false);
  /** null: not signed in. `ai`: the hub has its own AI model (OPENAI_*). */
  const [session, setSession] = useState<{ ai: boolean; romm: boolean } | null>();
  const load = () => api<{ ai: boolean; romm: boolean }>('/session').then(setSession, () => setSession(null));
  useEffect(() => { void load(); }, []);
  if (session === undefined) return null;
  if (!session) return <Login onIn={load} />;

  const [, page, provider, id] = location.pathname.split('/');
  if (page === 'reader' && provider && id) return <HubReader provider={provider} id={decodeURIComponent(id)} settings={settings} setSettings={setSettings} hubAi={session.ai} />;
  const current = PAGES.find((known) => known.path === `/${page}`);
  if (!current) {
    const logout = async () => { saveKey(''); await api('/logout', { method: 'POST' }); setSession(null); };
    return (
      <main className="hub">
        <header className="hub-bar"><Icon name="wutdo_logo" /><h1>WutDo hub</h1><button className={`icon-btn${appearance ? ' on' : ''}`} onClick={() => setAppearance(!appearance)} aria-label="Appearance"><Icon name="palette" /></button><button className="text" onClick={logout}><Icon name="logout" />Log out</button></header>
        {appearance && <section className="card"><AppearanceFields settings={settings} set={(patch) => setSettings((s) => ({ ...s, ...patch }))} materialYou={false} /></section>}
        <nav className="hub-links">
          {PAGES.map((link) => <a key={link.path} className="hub-link" href={link.path}><Icon name={link.icon} />{link.title}</a>)}
        </nav>
      </main>
    );
  }
  return (
    <main className="hub">
      <TopBar title={current.title} onBack={() => location.assign('/')} />
      {page === 'library' ? <Library romm={session.romm} /> : page === 'in-progress' ? <Jobs /> : <Admin />}
    </main>
  );
}

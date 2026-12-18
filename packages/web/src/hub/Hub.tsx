import { type FormEvent, useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { useSettings } from '../settings';
import { useApplyTheme } from '../theme';
import { Notice, TopBar, useGuard } from '../ui';
import { Admin } from './Admin';
import { api, saveKey } from './api';
import { HubReader } from './HubReader';
import { Jobs } from './Jobs';
import { Library } from './Library';

const PAGES = [
  { path: '/library', title: 'Library', icon: 'local_library' },
  { path: '/in-progress', title: 'In progress', icon: 'pending_actions' },
  { path: '/admin', title: 'Admin', icon: 'admin_panel_settings' },
];

function Login({ onIn }: { onIn: () => void }) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const { err, guard } = useGuard();
  const submit = (e: FormEvent) => { e.preventDefault(); void guard(async () => { await api('/login', { method: 'POST', body: { user, password } }); onIn(); }); };
  return (
    <main className="hub">
      <header className="hub-bar"><Icon name="wutdo_logo" /><h1>WutDo hub</h1></header>
      <form className="card" onSubmit={submit}>
        <h2>Log in</h2>
        <label className="field"><Icon name="person" /><input autoFocus autoComplete="username" value={user} onChange={(e) => setUser(e.target.value)} placeholder="User" /></label>
        <label className="field"><Icon name="key" /><input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password" /></label>
        <Notice err={err} />
        <div className="actions"><button className="filled" disabled={!user || !password}>Log in</button></div>
      </form>
    </main>
  );
}

/** The hub's web pages, chosen by path. A dashboard session (or a saved admin key) is needed for all of them. */
export function Hub() {
  const [settings, setSettings] = useSettings();
  useApplyTheme(settings);
  const [signedIn, setSignedIn] = useState<boolean>();
  useEffect(() => { api('/session').then(() => setSignedIn(true), () => setSignedIn(false)); }, []);
  if (signedIn === undefined) return null;
  if (!signedIn) return <Login onIn={() => setSignedIn(true)} />;

  const [, page, provider, id] = location.pathname.split('/');
  if (page === 'reader' && provider && id) return <HubReader provider={provider} id={decodeURIComponent(id)} settings={settings} setSettings={setSettings} />;
  const current = PAGES.find((known) => known.path === `/${page}`);
  if (!current) {
    const logout = async () => { saveKey(''); await api('/logout', { method: 'POST' }); setSignedIn(false); };
    return (
      <main className="hub">
        <header className="hub-bar"><Icon name="wutdo_logo" /><h1>WutDo hub</h1><button className="text" onClick={logout}><Icon name="logout" />Log out</button></header>
        <nav className="hub-links">
          {PAGES.map((link) => <a key={link.path} className="hub-link" href={link.path}><Icon name={link.icon} />{link.title}</a>)}
        </nav>
      </main>
    );
  }
  return (
    <main className="hub">
      <TopBar title={current.title} onBack={() => location.assign('/')} />
      {page === 'library' ? <Library /> : page === 'in-progress' ? <Jobs /> : <Admin />}
    </main>
  );
}

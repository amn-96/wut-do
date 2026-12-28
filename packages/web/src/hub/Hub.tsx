import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { useSettings } from '../settings';
import { useApplyTheme } from '../theme';
import { Admin } from './Admin';
import { type Session, api, saveKey } from './api';
import { Login } from './Login';

/** The hub's admin page. It needs a dashboard session (or a saved admin key). */
export function Hub() {
  const [stored, setSettings] = useSettings();
  // A browser has no system accent, so Material You falls back to the custom color.
  const settings = stored.palette === 'dynamic' ? { ...stored, palette: 'custom' as const } : stored;
  useApplyTheme(settings);
  /** null: not signed in. */
  const [session, setSession] = useState<Session | null>();
  const load = () => api<Session>('/session').then(setSession, () => setSession(null));
  useEffect(() => { void load(); }, []);
  if (session === undefined) return null;
  if (!session) return <Login onIn={load} />;

  const logout = async () => { saveKey(''); await api('/logout', { method: 'POST' }); setSession(null); };
  return (
    <main className="hub">
      <header className="hub-bar">
        <Icon name="wutdo_logo" /><h1>WutDo hub</h1>
        <a className="text" href="/app/"><Icon name="open_in_new" />App</a>
        <button className="text" onClick={logout}><Icon name="logout" />Log out</button>
      </header>
      <Admin session={session} reload={load} settings={settings} setSettings={setSettings} />
    </main>
  );
}

import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { Notice } from '../ui';
import { api, saveKey, savedKey } from './api';
import { Browse } from './Browse';
import { Devices } from './Devices';
import { Status } from './Status';

export function Admin() {
  const [isAdmin, setIsAdmin] = useState<boolean>();
  const [draft, setDraft] = useState('');
  const check = () => api<{ role: string }>('/session').then((session) => setIsAdmin(session.role === 'admin'), () => setIsAdmin(false));
  useEffect(() => { void check(); }, []);
  if (isAdmin === undefined) return null;
  if (!isAdmin) {
    return (
      <section className="card">
        <h2>Admin key</h2>
        <p className="note">One of the hub's API keys (API_KEYS). It is kept in this browser only.</p>
        {savedKey() && <Notice err="Key rejected" />}
        <form className="actions" onSubmit={(e) => { e.preventDefault(); saveKey(draft.trim()); setDraft(''); void check(); }}>
          <label className="field"><Icon name="key" /><input type="password" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Admin key" /></label>
          <button className="filled" disabled={!draft.trim()}>Save</button>
        </form>
      </section>
    );
  }
  return (
    <>
      <div className="actions"><button className="text" onClick={() => { saveKey(''); setIsAdmin(false); }}>Change key</button></div>
      <Browse />
      <Status />
      <Devices />
    </>
  );
}

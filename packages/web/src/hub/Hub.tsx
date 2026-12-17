import { useState } from 'react';
import { Icon } from '../Icon';
import { saveKey, savedKey } from './api';
import { Browse } from './Browse';
import { Devices } from './Devices';
import { Status } from './Status';

export function Hub() {
  const [key, setKey] = useState(savedKey());
  const [draft, setDraft] = useState('');
  if (!key) {
    return (
      <main className="hub">
        <section className="card">
          <h2>Admin key</h2>
          <p className="note">One of the hub's API keys (API_KEYS). It is kept in this browser only.</p>
          <form className="actions" onSubmit={(e) => { e.preventDefault(); saveKey(draft.trim()); setKey(draft.trim()); }}>
            <label className="field"><Icon name="key" /><input type="password" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Admin key" /></label>
            <button className="filled" disabled={!draft.trim()}>Save</button>
          </form>
        </section>
      </main>
    );
  }
  return (
    <main className="hub">
      <header className="hub-bar">
        <Icon name="dns" /><h1>Game Guide Duo hub</h1>
        <button className="text" onClick={() => { saveKey(''); setKey(''); }}>Change key</button>
      </header>
      <Browse />
      <Status />
      <Devices />
    </main>
  );
}

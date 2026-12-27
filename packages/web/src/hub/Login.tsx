import { type FormEvent, useState } from 'react';
import { Icon } from '../Icon';
import { Notice, useGuard } from '../ui';
import { api } from './api';
import './hub.css';

export function Login({ onIn }: { onIn: () => Promise<void> }) {
  const [user, setUser] = useState('');
  const [password, setPassword] = useState('');
  const { err, guard } = useGuard();
  const submit = (e: FormEvent) => { e.preventDefault(); void guard(async () => { await api('/login', { method: 'POST', body: { user, password } }); await onIn(); }); };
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

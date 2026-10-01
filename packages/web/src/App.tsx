import { type Game, type GuideRef, ProxyHttpClient, createProviders, detectToc, splitBlocks, summarizeGuide, RetroAchievementsClient, type RaGameProgress } from '@guide-shelf/core';
import { useMemo, useState } from 'react';
import { useSettings } from './settings';

type Tab = 'guides' | 'achievements' | 'settings';

export function App() {
  const [settings, setSettings] = useSettings();
  const [tab, setTab] = useState<Tab>('guides');
  const http = useMemo(() => new ProxyHttpClient(settings.serverUrl), [settings.serverUrl]);
  const providers = useMemo(() => createProviders(http), [http]);

  return (
    <div className="app">
      <nav>
        {(['guides', 'achievements', 'settings'] as Tab[]).map((t) => (
          <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>
      {tab === 'guides' && <Guides providers={providers} settings={settings} />}
      {tab === 'achievements' && <Achievements http={http} settings={settings} />}
      {tab === 'settings' && <SettingsPane settings={settings} setSettings={setSettings} />}
    </div>
  );
}

function Guides({ providers, settings }: { providers: ReturnType<typeof createProviders>; settings: ReturnType<typeof useSettings>[0] }) {
  const [pid, setPid] = useState(providers[0]!.id);
  const [q, setQ] = useState('');
  const [games, setGames] = useState<Game[]>([]);
  const [guides, setGuides] = useState<GuideRef[]>([]);
  const [text, setText] = useState<string | null>(null);
  const [summary, setSummary] = useState('');
  const [err, setErr] = useState('');
  const provider = providers.find((p) => p.id === pid)!;

  const guard = async (fn: () => Promise<void>) => { setErr(''); try { await fn(); } catch (e) { setErr(String((e as Error).message ?? e)); } };

  if (text !== null) {
    const toc = detectToc(text);
    const blocks = splitBlocks(text);
    return (
      <div>
        <button onClick={() => { setText(null); setSummary(''); }}>← back</button>{' '}
        <button onClick={() => guard(async () => setSummary(await summarizeGuide(settings.ai, text)))}>Summarize (AI)</button>
        {err && <p className="err">{err}</p>}
        {summary && <pre className="summary">{summary}</pre>}
        <details><summary>Contents ({toc.length})</summary><ul>{toc.map((t) => <li key={t.line} style={{ marginLeft: (t.level - 1) * 12 }}>{t.title}</li>)}</ul></details>
        <article style={{ fontSize: settings.fontSize }}>
          {blocks.map((b, i) => b.type === 'prose' ? <p key={i}>{b.text}</p> : <pre key={i}>{b.text}</pre>)}
        </article>
      </div>
    );
  }

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); guard(async () => { setGuides([]); setGames(await provider.searchGames(q)); }); }}>
        <select value={pid} onChange={(e) => setPid(e.target.value as typeof pid)}>{providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>{' '}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games" /> <button>Search</button>
      </form>
      {err && <p className="err">{err}</p>}
      {guides.length === 0 && <ul>{games.map((g) => <li key={g.id}><a href="#" onClick={(e) => { e.preventDefault(); guard(async () => setGuides(await provider.listGuides(g))); }}>{g.title}</a> <small>{g.platform}</small></li>)}</ul>}
      {guides.length > 0 && <><button onClick={() => setGuides([])}>← games</button><ul>{guides.map((g) => <li key={g.id}><a href="#" onClick={(e) => { e.preventDefault(); guard(async () => { const c = await provider.fetchGuide(g); if (c.kind === 'txt') setText(c.text); else setErr('HTML guides not wired in web prototype yet'); }); }}>{g.title}</a> <small>{g.format}</small></li>)}</ul></>}
    </div>
  );
}

function Achievements({ http, settings }: { http: ProxyHttpClient; settings: ReturnType<typeof useSettings>[0] }) {
  const [gameId, setGameId] = useState('');
  const [data, setData] = useState<RaGameProgress | null>(null);
  const [err, setErr] = useState('');
  const load = async () => { setErr(''); try { setData(await new RetroAchievementsClient(http, settings.ra).gameProgress(Number(gameId))); } catch (e) { setErr(String((e as Error).message)); } };
  return (
    <div>
      <input value={gameId} onChange={(e) => setGameId(e.target.value)} placeholder="RA game id" /> <button onClick={load}>Load</button>
      {err && <p className="err">{err}</p>}
      {data && <><h3>{data.title} ({data.consoleName}) {data.numAwarded}/{data.numAchievements}</h3>
        <ul>{data.achievements.map((a) => <li key={a.id} style={{ opacity: a.earned ? 1 : 0.55 }}><img src={a.badgeUrl} width={32} /> <b>{a.title}</b> ({a.points}) {a.type && <em>{a.type}</em>}<br /><small>{a.description}</small></li>)}</ul></>}
    </div>
  );
}

function SettingsPane({ settings, setSettings }: { settings: ReturnType<typeof useSettings>[0]; setSettings: ReturnType<typeof useSettings>[1] }) {
  const f = (label: string, value: string, on: (v: string) => void, type = 'text') => (
    <label>{label}<input type={type} value={value} onChange={(e) => on(e.target.value)} /></label>
  );
  return (
    <div className="settings">
      <h3>Server</h3>{f('Server URL', settings.serverUrl, (v) => setSettings({ ...settings, serverUrl: v }))}
      <h3>AI (OpenAI-compatible)</h3>
      {f('Base URL', settings.ai.baseUrl, (v) => setSettings({ ...settings, ai: { ...settings.ai, baseUrl: v } }))}
      {f('API key (optional)', settings.ai.apiKey, (v) => setSettings({ ...settings, ai: { ...settings.ai, apiKey: v } }), 'password')}
      {f('Model', settings.ai.model, (v) => setSettings({ ...settings, ai: { ...settings.ai, model: v } }))}
      <h3>RetroAchievements</h3>
      {f('Username', settings.ra.username, (v) => setSettings({ ...settings, ra: { ...settings.ra, username: v } }))}
      {f('Web API key', settings.ra.apiKey, (v) => setSettings({ ...settings, ra: { ...settings.ra, apiKey: v } }), 'password')}
      <p><small>Prototype stores keys in localStorage. The Android build should move them to the Keystore (see docs/ARCHITECTURE.md).</small></p>
    </div>
  );
}

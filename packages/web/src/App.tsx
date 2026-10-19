import { ContentService, guideKey, type Game, type GuideRef, type ProviderId, ProxyHttpClient, RetroAchievementsClient, type RaGameProgress, type ViewDoc, createProviders, toViewDoc } from '@guide-shelf/core';
import { useMemo, useState } from 'react';
import { IndexedDbGuideStore, IndexedDbShelfStore } from './idbStore';
import { Library } from './Library';
import { Reader } from './Reader';
import { type Settings, useSettings } from './settings';

type Tab = 'guides' | 'library' | 'achievements' | 'settings';

export function App() {
  const [settings, setSettings] = useSettings();
  const [tab, setTab] = useState<Tab>('guides');
  const http = useMemo(() => new ProxyHttpClient(settings.serverUrl), [settings.serverUrl]);
  const service = useMemo(() => new ContentService(createProviders(http), new IndexedDbGuideStore(), { http, shelf: new IndexedDbShelfStore() }), [http]); // http also saves guide images

  return (
    <div className="app">
      <nav>
        {(['guides', 'library', 'achievements', 'settings'] as Tab[]).map((t) => (
          <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>
        ))}
      </nav>
      {tab === 'guides' && <Guides service={service} settings={settings} setSettings={setSettings} />}
      {tab === 'library' && <LibraryTab service={service} settings={settings} setSettings={setSettings} />}
      {tab === 'achievements' && <Achievements http={http} settings={settings} />}
      {tab === 'settings' && <SettingsPane settings={settings} setSettings={setSettings} />}
    </div>
  );
}

function useGuard() {
  const [err, setErr] = useState('');
  const guard = async (fn: () => Promise<void>) => { setErr(''); try { await fn(); } catch (e) { setErr(String((e as Error).message ?? e)); } };
  return { err, guard };
}

interface Open { ref: GuideRef; doc: ViewDoc }
interface ReaderProps { service: ContentService; settings: Settings; setSettings: (s: Settings) => void }

function LibraryTab({ service, settings, setSettings }: ReaderProps) {
  const [open, setOpen] = useState<Open | null>(null);
  const { err, guard } = useGuard();
  if (open) return <Reader service={service} doc={open.doc} title={open.ref.title} guideKey={guideKey(open.ref)} settings={settings} setSettings={setSettings} onBack={() => setOpen(null)} />;
  return <>{err && <p className="err">{err}</p>}<Library service={service} onOpen={(ref) => guard(async () => setOpen({ ref, doc: toViewDoc(await service.getGuide(ref)) }))} /></>;
}

function Guides({ service, settings, setSettings }: ReaderProps) {
  const sources = service.sources();
  const [pid, setPid] = useState<ProviderId>(sources[0]!.id);
  const [q, setQ] = useState('');
  const [games, setGames] = useState<Game[]>([]);
  const [guides, setGuides] = useState<GuideRef[] | null>(null);
  const [top, setTop] = useState<GuideRef[]>([]);
  const [open, setOpen] = useState<Open | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const { err, guard } = useGuard();
  const run = (fn: () => Promise<void>) => { setBusy(true); setProgress(''); return guard(fn).finally(() => setBusy(false)); };

  if (open) return <Reader service={service} doc={open.doc} title={open.ref.title} guideKey={guideKey(open.ref)} settings={settings} setSettings={setSettings} onBack={() => setOpen(null)} />;

  const maps = guides?.filter((g) => g.format === 'image') ?? [];
  const openGuide = (g: GuideRef) => run(async () => setOpen({ ref: g, doc: toViewDoc(await service.getGuide(g, { onProgress: (d, t, phase) => setProgress(`${phase === 'images' ? 'saving images' : 'page'} ${d}/${t}`) })) }));
  const guideList = (list: GuideRef[]) => (
    <ul>{list.map((g) => <li key={g.id}><a href="#" onClick={(e) => { e.preventDefault(); openGuide(g); }}>{g.title}</a>{' '}
      <small>{[g.platform, g.author, g.size, g.format, ...(g.badges ?? [])].filter(Boolean).join(' · ')}</small></li>)}</ul>
  );

  return (
    <div>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { setGuides(null); setGames(await service.searchGames(pid, q)); }); }}>
        <select value={pid} onChange={(e) => setPid(e.target.value as ProviderId)}>{sources.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>{' '}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games" /> <button disabled={busy}>Search</button>
      </form>
      {busy && <p>Loading… {progress || '(first request to a site can take 10s+)'}</p>}
      {err && <p className="err">{err}</p>}
      {!guides && <ul>{games.map((g) => <li key={g.id}><a href="#" onClick={(e) => { e.preventDefault(); run(async () => { const all = await service.listGuides(g); setTop(await service.topGuides(g)); setGuides(all); }); }}>{g.title}</a> <small>{g.platform}</small></li>)}</ul>}
      {guides && <>
        <button onClick={() => setGuides(null)}>← games</button>
        {guides.length === 0 && <p>No guides listed for this game.</p>}
        {[{ label: 'Top picks', list: top }, { label: top.length ? 'All guides' : '', list: guides.filter((g) => g.format !== 'image') }].map(({ label, list }) => list.length > 0 && <div key={label}>{label && <h4>{label}</h4>}{guideList(list)}</div>)}
        {maps.length > 0 && <details><summary>Maps and images ({maps.length})</summary>{guideList(maps)}</details>}
      </>}
    </div>
  );
}

function Achievements({ http, settings }: { http: ProxyHttpClient; settings: Settings }) {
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

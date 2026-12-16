import { useState } from 'react';
import { Icon } from '../Icon';
import { Notice, fmt, useGuard } from '../ui';
import { type Metrics, type Tunables, api, usePoll } from './api';

const SETTINGS: Array<[keyof Tunables, string]> = [
  ['cachePageTtlHours', 'Page cache lifetime (hours)'],
  ['cacheImageTtlHours', 'Image cache lifetime (hours)'],
  ['browserImageConcurrency', 'Parallel image fetches per Cloudflare host'],
  ['browserIdleMs', 'Close idle Chromium after (ms)'],
  ['ratePerMin', 'Requests per minute (per key and IP)'],
  ['rateBurst', 'Request burst'],
];

const Stat = ({ label, value }: { label: string; value: string | number }) => <div className="stat"><b>{value}</b><span className="row-meta">{label}</span></div>;
const Line = ({ label, value }: { label: string; value: string }) => <div className="row"><span className="row-main"><span className="row-title">{label}</span></span><span className="row-meta">{value}</span></div>;

function Settings() {
  const stored = usePoll<Tunables>('/settings', 60_000);
  const [draft, setDraft] = useState<Partial<Record<keyof Tunables, string>>>({});
  const { err, guard, retry } = useGuard();
  const save = () => guard(async () => {
    await api('/settings', { method: 'PUT', body: Object.fromEntries(Object.entries(draft).map(([name, text]) => [name, Number(text)])) });
    setDraft({});
    await stored.reload();
  });
  return (
    <>
      <h3>Settings</h3>
      <Notice err={err || stored.error} onRetry={err ? retry : undefined} />
      {stored.value && SETTINGS.map(([name, label]) => (
        <label key={name} className="outlined">{label}<input type="number" value={draft[name] ?? stored.value![name]} onChange={(e) => setDraft({ ...draft, [name]: e.target.value })} /></label>
      ))}
      <div className="actions"><button className="filled" disabled={!Object.keys(draft).length} onClick={save}>Save</button></div>
    </>
  );
}

export function Status() {
  const cache = usePoll<{ entries: number; bytes: number }>('/cache');
  const metrics = usePoll<Metrics>('/hub/metrics');
  const { err, guard, retry } = useGuard();
  const purge = () => confirm('Delete every cached page and image?') && guard(async () => { await api('/cache', { method: 'DELETE' }); await cache.reload(); });
  const counts = metrics.value?.cache;

  return (
    <section className="card">
      <h2>Status</h2>
      <Notice err={err || cache.error || metrics.error} onRetry={err ? retry : undefined} />
      {cache.value && (
        <div className="actions">
          <Stat label="cache entries" value={cache.value.entries} />
          <Stat label="cache size" value={fmt(cache.value.bytes)} />
          <button className="text danger" onClick={purge}><Icon name="delete" />Purge cache</button>
        </div>
      )}
      {metrics.value && counts && (
        <>
          <h3>Since {new Date(metrics.value.since).toLocaleString()}</h3>
          <div className="actions">
            <Stat label="cache hits" value={counts.hit} />
            <Stat label="stale" value={counts.stale} />
            <Stat label="misses" value={counts.miss} />
            <Stat label="uncacheable" value={counts.bypass} />
            <Stat label="cache writes" value={`${metrics.value.cacheWrites.count} (${fmt(metrics.value.cacheWrites.bytes)})`} />
          </div>
          <h3>Upstream fetches</h3>
          {Object.entries(metrics.value.upstream).map(([host, stats]) => (
            <Line key={host} label={host} value={`${stats.fetches} fetches, ${fmt(stats.bytes)}, ${Object.entries(stats.byStatus).map(([status, n]) => `${status}: ${n}`).join(' ')}`} />
          ))}
          <h3>Requests by client</h3>
          {Object.entries(metrics.value.requestsByClient).map(([client, n]) => <Line key={client} label={client} value={String(n)} />)}
        </>
      )}
      <Settings />
    </section>
  );
}

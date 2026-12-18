import type { Game, GuideRef } from '@wutdo/core';
import { useState } from 'react';
import { Icon } from '../Icon';
import { Empty, Notice, useGuard } from '../ui';
import { type PrecacheJob, type SearchHit, api, usePoll } from './api';

const SOURCES_KEY = 'hubSources';
const sameGuide = (a: GuideRef, b: GuideRef) => a.provider === b.provider && a.id === b.id;
const meta = (guide: GuideRef) => [guide.author, guide.section, guide.size, guide.format, ...(guide.badges ?? [])].filter(Boolean).join(' · ');

/** `ahead`: queued jobs (of either list) that run before this one. */
const jobLabel = (job: PrecacheJob, ahead = 0) =>
  job.status === 'queued' ? `queued${ahead ? `, ${ahead} ahead` : ''}`
  : job.status === 'running' ? `${job.phase === 'images' ? 'images' : 'pages'} ${job.done}/${job.total}`
  : job.status === 'failed' ? `failed: ${job.error}`
  : `${job.pages} page(s), ${job.images} image(s)${job.failed.length ? `, ${job.failed.length} failed` : ''}`;

const jobRow = (job: PrecacheJob, ahead: number) => (
  <div key={job.id} className="row">
    <span className="row-main">
      <span className="row-title">{job.ref.gameTitle ?? job.ref.title}{job.ref.gameTitle ? ` - ${job.ref.title}` : ''}</span>
      <span className="row-meta">{jobLabel(job, ahead)}</span>
      {job.status === 'running' && <span className="meter"><div style={{ width: `${job.total ? (100 * job.done) / job.total : 0}%` }} /></span>}
    </span>
    <span className={`chip${job.status === 'done' ? ' ok' : job.status === 'failed' ? ' tint' : ''}`}>{job.status}</span>
  </div>
);

export function Browse() {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [game, setGame] = useState<Game>();
  const [guides, setGuides] = useState<GuideRef[]>();
  const [busy, setBusy] = useState(false);
  const jobs = usePoll<PrecacheJob[]>('/hub/precache', 2000);
  const sources = usePoll<Array<{ id: string; name: string }>>('/hub/sources', 600_000);
  const [off, setOff] = useState(new Set<string>(JSON.parse(localStorage.getItem(SOURCES_KEY) ?? '[]')));
  const toggle = (id: string) => { const next = new Set(off); if (!next.delete(id)) next.add(id); localStorage.setItem(SOURCES_KEY, JSON.stringify([...next])); setOff(next); };
  const picked = sources.value?.filter((s) => !off.has(s.id)).map((s) => s.id) ?? [];
  /** Device fetches and parser-stamp rebuilds also run as jobs; they are listed apart from the ones started here. */
  const [mine, builds] = [jobs.value?.filter((job) => !job.fillGaps) ?? [], jobs.value?.filter((job) => job.fillGaps) ?? []];
  const queued = jobs.value?.filter((job) => job.status === 'queued') ?? [];
  const runningCount = jobs.value?.filter((job) => job.status === 'running').length ?? 0;
  const ahead = (job: PrecacheJob) => queued.filter((other) => other.id < job.id).length;
  const jobFor = (guide: GuideRef) => mine.findLast((job) => sameGuide(job.ref, guide));
  const { err, guard, retry } = useGuard();
  const run = (work: () => Promise<void>) => { setBusy(true); return guard(work).finally(() => setBusy(false)); };

  const search = () => run(async () => { setGame(undefined); setGuides(undefined); setHits(await api<SearchHit[]>(`/hub/search?${new URLSearchParams({ q: query, providers: picked.join(',') })}`)); });
  const open = (picked: Game) => run(async () => {
    setGame(picked);
    setGuides(undefined);
    setGuides(await api<GuideRef[]>(`/hub/guides?${new URLSearchParams({ provider: picked.provider, gameId: picked.id, title: picked.title, url: picked.url })}`));
  });
  const precache = (ref: GuideRef) => guard(async () => { await api('/hub/precache', { method: 'POST', body: { ref } }); await jobs.reload(); });

  return (
    <section className="card">
      <h2>Search and pre-cache</h2>
      <form className="actions" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <label className="field"><Icon name="search" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Game title" /></label>
        <button className="filled" disabled={busy || !query.trim() || !picked.length}>Search</button>
      </form>
      <div className="actions">
        {sources.value?.map((s) => <label key={s.id} className="check"><input type="checkbox" checked={!off.has(s.id)} onChange={() => toggle(s.id)} />{s.name}</label>)}
      </div>
      <Notice err={err} onRetry={retry} />
      <div className="hub-panes">
        <div>
          {hits?.map((hit) => (
            <div key={hit.provider}>
              <h3>{hit.name}</h3>
              {hit.error && <Notice err={hit.error} />}
              {hit.games.map((found) => (
                <button key={found.id} className={`row${game?.id === found.id && game.provider === found.provider ? ' current' : ''}`} onClick={() => open(found)}>
                  <span className="row-main"><span className="row-title">{found.title}</span><span className="row-meta">{[found.platform, found.year].filter(Boolean).join(' · ')}</span></span>
                  <Icon name="chevron_right" />
                </button>
              ))}
            </div>
          ))}
          {hits && !hits.some((hit) => hit.games.length) && <Empty icon="search_off" title="No games found" />}
        </div>
        <div>
          {game && <h3>{game.title}</h3>}
          {guides?.map((guide) => {
            const job = jobFor(guide);
            const active = job?.status === 'queued' || job?.status === 'running';
            return (
              <div key={guide.id} className="row">
                <span className="row-main"><span className="row-title">{guide.title}</span><span className="row-meta">{job ? jobLabel(job, ahead(job)) : meta(guide)}</span></span>
                <button className="tonal" disabled={active} onClick={() => precache(guide)}><Icon name={active ? 'hourglass_empty' : 'download'} />{active ? job.status : 'Pre-cache'}</button>
              </div>
            );
          })}
          {guides && !guides.length && <Empty icon="menu_book" title="No guides" />}
        </div>
      </div>
      <Notice err={jobs.error} />
      {(runningCount > 0 || queued.length > 0) && <p className="row-meta" role="status">{runningCount} running, {queued.length} queued</p>}
      {!!mine.length && <h3>Pre-cache jobs</h3>}
      {mine.toReversed().map((job) => jobRow(job, ahead(job)))}
      {!!builds.length && (
        <details>
          <summary>Archive builds ({builds.filter((job) => job.status === 'queued' || job.status === 'running').length} pending, {builds.length} total)</summary>
          {builds.toReversed().map((job) => jobRow(job, ahead(job)))}
        </details>
      )}
    </section>
  );
}

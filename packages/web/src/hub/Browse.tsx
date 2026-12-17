import type { Game, GuideRef } from '@game-guide-duo/core';
import { useState } from 'react';
import { Icon } from '../Icon';
import { Empty, Notice, useGuard } from '../ui';
import { type PrecacheJob, type SearchHit, api, usePoll } from './api';

const meta = (guide: GuideRef) => [guide.author, guide.section, guide.size, guide.format, ...(guide.badges ?? [])].filter(Boolean).join(' · ');

const jobLabel = (job: PrecacheJob) =>
  job.status === 'queued' ? 'queued'
  : job.status === 'running' ? `${job.phase === 'images' ? 'images' : 'pages'} ${job.done}/${job.total}`
  : job.status === 'failed' ? `failed: ${job.error}`
  : `${job.pages} page(s), ${job.images} image(s)${job.failed.length ? `, ${job.failed.length} failed` : ''}`;

export function Browse() {
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [game, setGame] = useState<Game>();
  const [guides, setGuides] = useState<GuideRef[]>();
  const [busy, setBusy] = useState(false);
  const jobs = usePoll<PrecacheJob[]>('/hub/precache', 2000);
  const { err, guard, retry } = useGuard();
  const run = (work: () => Promise<void>) => { setBusy(true); return guard(work).finally(() => setBusy(false)); };

  const search = () => run(async () => { setGame(undefined); setGuides(undefined); setHits(await api<SearchHit[]>(`/hub/search?q=${encodeURIComponent(query)}`)); });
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
        <button className="filled" disabled={busy || !query.trim()}>Search</button>
      </form>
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
          {guides?.map((guide) => (
            <div key={guide.id} className="row">
              <span className="row-main"><span className="row-title">{guide.title}</span><span className="row-meta">{meta(guide)}</span></span>
              <button className="tonal" onClick={() => precache(guide)}><Icon name="download" />Pre-cache</button>
            </div>
          ))}
          {guides && !guides.length && <Empty icon="menu_book" title="No guides" />}
        </div>
      </div>
      {!!jobs.value?.length && <h3>Pre-cache jobs</h3>}
      <Notice err={jobs.error} />
      {jobs.value?.toReversed().map((job) => (
        <div key={job.id} className="row">
          <span className="row-main">
            <span className="row-title">{job.ref.gameTitle ?? job.ref.title}{job.ref.gameTitle ? ` - ${job.ref.title}` : ''}</span>
            <span className="row-meta">{jobLabel(job)}</span>
            {job.status === 'running' && <span className="meter"><div style={{ width: `${job.total ? (100 * job.done) / job.total : 0}%` }} /></span>}
          </span>
          <span className={`chip${job.status === 'done' ? ' ok' : job.status === 'failed' ? ' tint' : ''}`}>{job.status}</span>
        </div>
      ))}
    </section>
  );
}

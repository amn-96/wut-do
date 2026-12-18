import { Empty, Notice } from '../ui';
import { type PrecacheJob, usePoll } from './api';

const active = (job: PrecacheJob) => job.status === 'queued' || job.status === 'running';

/** `ahead`: queued jobs that run before this one. */
export const jobLabel = (job: PrecacheJob, ahead = 0) =>
  job.status === 'queued' ? `queued${ahead ? `, ${ahead} ahead` : ''}`
  : job.status === 'running' ? `${job.phase === 'images' ? 'images' : 'pages'} ${job.done}/${job.total}`
  : job.status === 'failed' ? `failed: ${job.error}`
  : `${job.pages} page(s), ${job.images} image(s)${job.failed.length ? `, ${job.failed.length} failed` : ''}`;

export const queuedAhead = (jobs: PrecacheJob[], job: PrecacheJob) => jobs.filter((other) => other.status === 'queued' && other.id < job.id).length;

/** Every pre-cache and archive build since the hub started, attributed to the device (or Hub) that asked. */
export function Jobs() {
  const jobs = usePoll<PrecacheJob[]>('/jobs', 2000);
  const all = jobs.value ?? [];
  const row = (job: PrecacheJob) => (
    <div key={job.id} className="row">
      <span className="row-main">
        <span className="row-title">{job.ref.gameTitle ?? job.ref.title}{job.ref.gameTitle ? ` - ${job.ref.title}` : ''}</span>
        <span className="row-meta">{job.source} · {job.fillGaps ? 'archive build' : 'pre-cache'} · {jobLabel(job, queuedAhead(all, job))}</span>
        {job.status === 'running' && <span className="meter"><div style={{ width: `${job.total ? (100 * job.done) / job.total : 0}%` }} /></span>}
      </span>
      <span className={`chip${job.status === 'done' ? ' ok' : job.status === 'failed' ? ' tint' : ''}`}>{job.status}</span>
    </div>
  );
  const pending = all.filter(active);
  const finished = all.filter((job) => !active(job)).toReversed();
  return (
    <>
      <Notice err={jobs.error} />
      <section className="card">
        <h2>Running and queued ({pending.length})</h2>
        {pending.map(row)}
        {jobs.value && !pending.length && <Empty icon="check_circle" title="Nothing running" />}
      </section>
      {!!finished.length && (
        <section className="card">
          <h2>Finished ({finished.length})</h2>
          {finished.map(row)}
        </section>
      )}
    </>
  );
}

import { type GuideRef, type HubArchiveInfo, PARSER_STAMPS } from '@wutdo/core';
import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { Empty, Notice, fmt, useGuard } from '../ui';
import { type Source, api, usePoll } from './api';

const gameOf = (ref: GuideRef) => ref.gameTitle ?? ref.title;

/** The game's RomM cover, linking to its RomM page; nothing when RomM has no match. */
function RommArt({ title }: { title: string }) {
  const [match, setMatch] = useState<{ name: string; coverUrl?: string; url: string } | null>(null);
  useEffect(() => { api<{ name: string; coverUrl?: string; url: string }>(`/romm/match?${new URLSearchParams({ title })}`).then(setMatch, () => setMatch(null)); }, [title]);
  if (!match) return null;
  return (
    <a className="hub-art" href={match.url} target="_blank" rel="noreferrer" title={`${match.name} in RomM`}>
      {match.coverUrl ? <img src={match.coverUrl} alt="" loading="lazy" /> : <Icon name="sports_esports" />}
    </a>
  );
}

/** Guides archived on the hub, by game. Archives from older parser code are being rebuilt. */
export function Archives({ romm, sources }: { romm: boolean; sources: Source[] }) {
  const archives = usePoll<HubArchiveInfo[]>('/archives', 10_000);
  const [filter, setFilter] = useState('');
  const { err, guard, retry } = useGuard();
  const remove = ({ key, ref }: HubArchiveInfo) => confirm(`Delete ${ref.title}?`) && guard(async () => { await api(`/archives?${new URLSearchParams({ key })}`, { method: 'DELETE' }); await archives.reload(); });
  const needle = filter.trim().toLowerCase();
  const games = new Map<string, HubArchiveInfo[]>();
  for (const archive of archives.value ?? []) {
    if (needle && !`${gameOf(archive.ref)} ${archive.ref.title}`.toLowerCase().includes(needle)) continue;
    games.set(gameOf(archive.ref), [...(games.get(gameOf(archive.ref)) ?? []), archive]);
  }
  return (
    <section className="card">
      <h2>Archived guides</h2>
      <div className="actions"><label className="field"><Icon name="search" /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" /></label></div>
      <Notice err={err || archives.error} onRetry={err ? retry : undefined} />
      {[...games].sort(([a], [b]) => a.localeCompare(b)).map(([game, guides]) => (
        <div key={game} className="hub-game">
          {romm && <RommArt title={game} />}
          <div className="hub-game-guides">
            <h3>{game}</h3>
            {guides.map((archive) => {
              const current = archive.parser === PARSER_STAMPS[archive.ref.provider];
              const meta = [sources.find((source) => source.id === archive.ref.provider)?.name, archive.ref.author, fmt(archive.bytes), !current && 'rebuilding'].filter(Boolean).join(' · ');
              return (
                <div key={archive.key} className="row">
                  <span className="row-main"><span className="row-title">{archive.ref.title}</span><span className="row-meta">{meta}</span></span>
                  <button className="icon-btn" onClick={() => remove(archive)} aria-label={`Delete ${archive.ref.title}`}><Icon name="delete" /></button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      {archives.value && !games.size && <Empty icon="menu_book" title={needle ? 'No matches' : 'No archived guides'} />}
    </section>
  );
}

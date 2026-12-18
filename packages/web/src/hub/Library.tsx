import { type GuideRef, type HubArchiveInfo, PARSER_STAMPS } from '@wutdo/core';
import { useEffect, useState } from 'react';
import { Icon } from '../Icon';
import { Empty, Notice, fmt } from '../ui';
import { api, usePoll } from './api';
import { providerNames } from './HubReader';

export const readerPath = (ref: GuideRef) => `/reader/${ref.provider}/${encodeURIComponent(ref.id)}`;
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

/** Guides archived on the hub, by game. Archives from older parser code are being rebuilt and cannot be opened yet. */
export function Library({ romm }: { romm: boolean }) {
  const archives = usePoll<HubArchiveInfo[]>('/archives', 60_000);
  const [filter, setFilter] = useState('');
  const needle = filter.trim().toLowerCase();
  const games = new Map<string, HubArchiveInfo[]>();
  for (const info of archives.value ?? []) {
    if (needle && !`${gameOf(info.ref)} ${info.ref.title}`.toLowerCase().includes(needle)) continue;
    games.set(gameOf(info.ref), [...(games.get(gameOf(info.ref)) ?? []), info]);
  }
  return (
    <>
      <div className="actions"><label className="field"><Icon name="search" /><input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" /></label></div>
      <Notice err={archives.error} />
      {[...games].sort(([a], [b]) => a.localeCompare(b)).map(([game, infos]) => (
        <section key={game} className="card hub-game">
          {romm && <RommArt title={game} />}
          <div className="hub-game-guides">
            <h2>{game}</h2>
            {infos.map((info) => {
              const current = info.parser === PARSER_STAMPS[info.ref.provider];
              const meta = [providerNames[info.ref.provider], info.ref.author, fmt(info.bytes), !current && 'rebuilding'].filter(Boolean).join(' · ');
              const body = <><span className="row-main"><span className="row-title">{info.ref.title}</span><span className="row-meta">{meta}</span></span><Icon name={current ? 'chevron_right' : 'hourglass_empty'} /></>;
              return current ? <a key={info.key} className="row" href={readerPath(info.ref)}>{body}</a> : <div key={info.key} className="row">{body}</div>;
            })}
          </div>
        </section>
      ))}
      {archives.value && !games.size && <Empty icon="menu_book" title={needle ? 'No matches' : 'No archived guides'} />}
    </>
  );
}

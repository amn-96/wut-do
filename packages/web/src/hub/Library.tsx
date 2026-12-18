import { type GuideRef, type HubArchiveInfo, PARSER_STAMPS } from '@wutdo/core';
import { useState } from 'react';
import { Icon } from '../Icon';
import { Empty, Notice, fmt } from '../ui';
import { usePoll } from './api';
import { providerNames } from './HubReader';

export const readerPath = (ref: GuideRef) => `/reader/${ref.provider}/${encodeURIComponent(ref.id)}`;
const gameOf = (ref: GuideRef) => ref.gameTitle ?? ref.title;

/** Guides archived on the hub, by game. Archives from older parser code are being rebuilt and cannot be opened yet. */
export function Library() {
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
        <section key={game} className="card">
          <h2>{game}</h2>
          {infos.map((info) => {
            const current = info.parser === PARSER_STAMPS[info.ref.provider];
            const meta = [providerNames[info.ref.provider], info.ref.author, fmt(info.bytes), !current && 'rebuilding'].filter(Boolean).join(' · ');
            const body = <><span className="row-main"><span className="row-title">{info.ref.title}</span><span className="row-meta">{meta}</span></span><Icon name={current ? 'chevron_right' : 'hourglass_empty'} /></>;
            return current ? <a key={info.key} className="row" href={readerPath(info.ref)}>{body}</a> : <div key={info.key} className="row">{body}</div>;
          })}
        </section>
      ))}
      {archives.value && !games.size && <Empty icon="menu_book" title={needle ? 'No matches' : 'No archived guides'} />}
    </>
  );
}

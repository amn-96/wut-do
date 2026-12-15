import { type ContentService, type FetchGuideOptions, type Game, type GuideRef, type ProviderId, guideKey } from '@guide-shelf/core';
import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { Choice, Empty, Notice, useGuard } from './ui';

interface Props { service: ContentService; onOpen: (ref: GuideRef, opts?: FetchGuideOptions) => Promise<void> }

const meta = (g: GuideRef) => [g.platform, g.author, g.size, g.format, ...(g.badges ?? [])].filter(Boolean).join(' · ');

export function Search({ service, onOpen }: Props) {
  const sources = service.sources();
  const [pid, setPid] = useState<ProviderId>(sources[0]!.id);
  const [q, setQ] = useState('');
  const [games, setGames] = useState<Game[]>([]);
  const [game, setGame] = useState<Game | null>(null);
  const [guides, setGuides] = useState<GuideRef[] | null>(null);
  const [top, setTop] = useState<GuideRef[]>([]);
  const [saved, setSaved] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState<{ id: string; progress: string } | null>(null);
  const { err, guard, retry } = useGuard();
  const run = (fn: () => Promise<void>) => { setBusy(true); return guard(fn).finally(() => setBusy(false)); };
  useEffect(() => { service.libraryGames().then((all) => setSaved(new Set(all.flatMap((g) => g.guides.map((x) => x.key))))); }, [service, opening]);

  const search = () => run(async () => { setGuides(null); setGame(null); setGames(await service.searchGames(pid, q)); });
  const pick = (g: Game) => run(async () => { setGame(g); const all = await service.listGuides(g); setTop(await service.topGuides(g)); setGuides(all); });
  const open = (g: GuideRef) => run(async () => {
    setOpening({ id: g.id, progress: 'starting…' });
    try { await onOpen(g, { onProgress: (d, t, phase) => setOpening({ id: g.id, progress: `${phase === 'images' ? 'saving images' : 'page'} ${d}/${t}` }) }); } finally { setOpening(null); }
  });

  const maps = guides?.filter((g) => g.format === 'image') ?? [];
  const text = guides?.filter((g) => g.format !== 'image') ?? [];
  const guideRow = (g: GuideRef, pick = false, ranked = false) => (
    <button key={g.id} className={`row${pick ? ' pick' : ''}`} disabled={busy} onClick={() => open(g)}>
      <span className="row-main">
        <span className="row-title">{g.title}</span>
        <span className="row-meta">{opening?.id === g.id ? opening.progress : meta(g)}</span>
      </span>
      {ranked && <span className="chip tint">Top pick</span>}
      {saved.has(guideKey(g)) && <span className="chip ok"><Icon name="check" />saved</span>}
    </button>
  );

  return (
    <main className={`screen search${guides ? ' has-guides' : ''}`}>
      <form className="search-bar" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement).blur(); search(); }}>
        <Choice label="Source" value={pid} cols={sources.length} options={sources.map((s) => ({ id: s.id, label: s.name }))} onChange={setPid} />
        <div className="field">
          <Icon name="search" />
          <input autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games" aria-label="Search games" />
          {q && <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="Clear"><Icon name="close" /></button>}
          <button className="icon-btn" disabled={busy || !q.trim()} aria-label="Search"><Icon name="arrow_forward" /></button>
        </div>
      </form>
      <Notice err={err} onRetry={retry} />
      {busy && !opening && !games.length && <div className="skeleton" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} />)}<small>First request to a site can take 10s+</small></div>}
      {!busy && !err && !games.length && <Empty icon="search" title="Find a guide">Pick a source and search for a game.</Empty>}
      <div className="panes">
        {games.length > 0 && (
          <section className="games-pane" aria-label="Games">
            {games.map((g) => (
              <button key={g.id} className="row" aria-current={game?.id === g.id ? 'true' : undefined} disabled={busy} onClick={() => pick(g)}>
                <span className="row-main"><span className="row-title">{g.title}</span></span>
                {g.platform && <span className="chip">{g.platform}</span>}
              </button>
            ))}
          </section>
        )}
        {guides && (
          <section className="guides-pane" aria-label="Guides">
            <button className="text only-narrow" onClick={() => setGuides(null)}><Icon name="arrow_back" />Games</button>
            <h2>{game?.title}</h2>
            {guides.length === 0 && <Empty icon="menu_book" title="No guides listed">This site has no guides for this game.</Empty>}
            {top.length > 0 && <><h3>Top picks</h3>{top.map((g, i) => guideRow(g, true, i === 0))}</>}
            {text.length > 0 && <><h3>{top.length ? 'All guides' : 'Guides'}</h3>{text.map((g) => guideRow(g))}</>}
            {maps.length > 0 && <details><summary>Maps and images ({maps.length})</summary>{maps.map((g) => guideRow(g))}</details>}
          </section>
        )}
      </div>
    </main>
  );
}

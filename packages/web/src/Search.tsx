import { type ContentService, type Game, type GuideRef, type ProviderId, type RommClient, type RommRom, guideKey, rommSlugs } from '@wutdo/core';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { SourceSheet, Thumb } from './RommParts';
import { Empty, Notice, Select, progressLabel, useDownloads, useGuard } from './ui';

/** `initial` (from the RomM browser) picks the source and runs the search on open. */
interface Props { service: ContentService; onOpen: (ref: GuideRef) => Promise<void>; initial?: { pid: ProviderId; query: string };
  /** Set when RomM is connected: searched first, with cover art, and marks site results the library already holds. */
  library?: RommClient }

const LIBRARY = 'library';
const meta = (g: GuideRef) => [g.platform, g.author, g.size, g.format, ...(g.badges ?? [])].filter(Boolean).join(' · ');

export function Search({ service, onOpen, initial, library }: Props) {
  const sources = service.sources();
  const [pid, setPid] = useState<ProviderId>(initial?.pid ?? sources[0]!.id);
  const [q, setQ] = useState(initial?.query ?? '');
  const [games, setGames] = useState<Game[]>([]);
  const [game, setGame] = useState<Game | null>(null);
  const [guides, setGuides] = useState<GuideRef[] | null>(null);
  const [top, setTop] = useState<GuideRef[]>([]);
  const [saved, setSaved] = useState(new Set<string>());
  /** Picked games that have a single walkthrough, by game id: they download from the results list without opening their guides. */
  const [primaries, setPrimaries] = useState<Record<string, GuideRef>>({});
  const [roms, setRoms] = useState<RommRom[]>([]);
  const [picked, setPicked] = useState<RommRom | null>(null);
  const [owned, setOwned] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const gamesScrollY = useRef(0);
  const downloads = useDownloads(service);
  const { err, guard, retry } = useGuard();
  const run = (fn: () => Promise<void>) => { setBusy(true); return guard(fn).finally(() => setBusy(false)); };
  useEffect(() => { service.libraryGames().then((all) => setSaved(new Set(all.flatMap((g) => g.guides.map((x) => x.key))))); }, [service, downloads.current?.ref.id, downloads.queued.length]);

  const markOwned = (found: Game[]) => {
    setOwned(new Set());
    found.forEach((g) => void library?.owns(g).then((yes) => yes && setOwned((all) => new Set(all).add(g.id)), () => undefined));
  };
  /** `platformSlug` (a picked library game's) lists the site results for that platform first; other labels stay below it. */
  /** With RomM connected a typed search always goes to the library first; a picked game then searches its chosen site. */
  const search = (source: ProviderId | typeof LIBRARY = library ? LIBRARY : pid, query = q, platformSlug?: string) => run(async () => {
    setGuides(null); setGame(null); setPrimaries({});
    if (source === LIBRARY) { setGames([]); setRoms(await library!.searchRoms(query)); return; }
    setRoms([]);
    const found = (await service.searchGames(source, query)).sort((a, b) => Number(rommSlugs(b.platform).includes(platformSlug!)) - Number(rommSlugs(a.platform).includes(platformSlug!)));
    setGames(found);
    markOwned(found);
  });
  useEffect(() => { if (initial) void search(initial.pid); }, []);
  const showGuides = async (g: Game) => {
    setGame(g);
    const all = await service.listGuides(g);
    setTop(await service.topGuides(g));
    gamesScrollY.current = window.scrollY;
    setGuides(all);
    window.scrollTo(0, 0);
  };
  const backToGames = () => { setGuides(null); requestAnimationFrame(() => window.scrollTo(0, gamesScrollY.current)); };
  const tap = (g: GuideRef) => (saved.has(guideKey(g)) ? run(() => onOpen(g)) : void service.enqueue(g));
  const pick = (g: Game) => {
    const known = primaries[g.id];
    if (known) return tap(known);
    return run(async () => {
      const primary = (await service.listGuides(g)).find((x) => x.primary);
      if (!primary) return showGuides(g);
      setGame(null);
      setGuides(null);
      setPrimaries((all) => ({ ...all, [g.id]: primary }));
      if (!saved.has(guideKey(primary))) void service.enqueue(primary);
    });
  };
  const status = (g: GuideRef) => {
    const key = guideKey(g);
    if (downloads.current && guideKey(downloads.current.ref) === key) return progressLabel(downloads.current);
    if (downloads.queued.some((r) => guideKey(r) === key)) return 'queued';
    const failure = downloads.failed.find((f) => guideKey(f.ref) === key);
    return failure ? `failed: ${failure.error} (tap to retry)` : meta(g);
  };

  const maps = guides?.filter((g) => g.format === 'image') ?? [];
  const text = guides?.filter((g) => g.format !== 'image') ?? [];
  const guideRow = (g: GuideRef, pick = false, ranked = false) => (
    <button key={g.id} className={`row${pick ? ' pick' : ''}`} disabled={busy} onClick={() => tap(g)}>
      <span className="row-main">
        <span className="row-title">{g.title}</span>
        <span className="row-meta">{status(g)}</span>
      </span>
      {ranked && <span className="chip tint">Top pick</span>}
      {saved.has(guideKey(g)) && <span className="chip ok"><Icon name="check" />saved</span>}
    </button>
  );

  return (
    <main className={`screen search${guides ? ' has-guides' : ''}`}>
      <form className="search-bar" onSubmit={(e) => { e.preventDefault(); (document.activeElement as HTMLElement).blur(); void search(); }}>
        {!library && <Select label="Source" value={pid} options={sources.map((s) => ({ id: s.id, label: s.name }))} onChange={setPid} />}
        <div className="field">
          <Icon name="search" />
          <input autoFocus={!initial} type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search games" aria-label="Search games" />
          {q && <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="Clear"><Icon name="close" /></button>}
          <button className="icon-btn" disabled={busy || !q.trim()} aria-label="Search"><Icon name="arrow_forward" /></button>
        </div>
      </form>
      <Notice err={err} onRetry={retry} />
      {busy && !games.length && !roms.length && <div className="skeleton" aria-busy="true">{[0, 1, 2, 3].map((i) => <div key={i} />)}<small>First request to a site can take 10s+</small></div>}
      {!busy && !err && !games.length && !roms.length && <Empty icon="search" title="Find a guide">{library ? 'Search your library, then pick a site.' : 'Pick a source and search for a game.'}</Empty>}
      {roms.length > 0 && (
        <section aria-label="Library">
          {roms.map((r) => (
            <button key={r.id} className="row romm-row" disabled={busy} onClick={() => setPicked(r)}>
              <Thumb src={r.coverSmallUrl} icon="videogame_asset" />
              <span className="row-main"><span className="row-title">{r.name}</span><span className="row-meta">{r.platform}</span></span>
            </button>
          ))}
        </section>
      )}
      {picked && <SourceSheet rom={picked} sources={sources} onClose={() => setPicked(null)} onPick={(source) => { setPicked(null); setPid(source); setQ(picked.name); void search(source, picked.name, picked.platformSlug); }} />}
      <div className="panes">
        {games.length > 0 && (
          <section className="games-pane" aria-label="Games">
            {games.map((g) => {
              const primary = primaries[g.id];
              return (
                <div key={g.id} className="game-row">
                  <button className="row" aria-current={game?.id === g.id ? 'true' : undefined} disabled={busy} onClick={() => pick(g)}>
                    <span className="row-main">
                      <span className="row-title">{g.title}</span>
                      {primary && <span className="row-meta">{saved.has(guideKey(primary)) ? 'Saved · tap to open' : status(primary)}</span>}
                    </span>
                    {owned.has(g.id) && <span className="chip ok"><Icon name="check" />In Library</span>}
                    {g.platform && <span className="chip">{g.platform}</span>}
                  </button>
                  {primary && <button className="tonal" disabled={busy} onClick={() => run(() => showGuides(g))}>More guides</button>}
                </div>
              );
            })}
          </section>
        )}
        {guides && (
          <section className="guides-pane" aria-label="Guides">
            <button className="text only-narrow" onClick={backToGames}><Icon name="arrow_back" />Games</button>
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

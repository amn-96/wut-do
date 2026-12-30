import { type ContentService, type Game, type GuideRef, type ProviderId, type RommClient, type RommRom, guideKey, rommSlugs } from '@wutdo/core';
import { useEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { slide } from './transition';
import { CachedThumb, SourceSheet } from './RommParts';
import { Empty, Notice, Select, progressLabel, useDownloads, useGuard } from './ui';

/** `initial` (from the RomM browser) picks the source and runs the search on open. */
interface Props { service: ContentService; /** The guide sites turned on in Settings; never empty. */ sources: Array<{ id: ProviderId; name: string }>; onOpen: (ref: GuideRef) => Promise<void>; initial?: { pid: ProviderId; rom: RommRom };
  /** A game's walkthrough started downloading: the screen can close, home's FAB shows the progress. */
  onQueued: () => void;
  /** Set when RomM is connected: searched first, with cover art, and marks site results the library already holds. */
  library?: RommClient }

const LIBRARY = 'library';
const meta = (g: GuideRef) => [g.platform, g.author, g.size, g.format, ...(g.badges ?? [])].filter(Boolean).join(' · ');

export function Search({ service, sources, onOpen, initial, library, onQueued }: Props) {
  const [pid, setPid] = useState<ProviderId>(initial?.pid ?? sources[0]!.id);
  const [q, setQ] = useState(initial?.rom.name ?? '');
  const [games, setGames] = useState<Game[]>([]);
  const [game, setGame] = useState<Game | null>(null);
  const [guides, setGuides] = useState<GuideRef[] | null>(null);
  const [top, setTop] = useState<GuideRef[]>([]);
  const [saved, setSaved] = useState(new Set<string>());
  const [roms, setRoms] = useState<RommRom[]>([]);
  /** Why the library search was skipped. */
  const [libraryErr, setLibraryErr] = useState('');
  /** The last title searched in the library, or on a site that had nothing: offered to the guide sites. */
  const [searched, setSearched] = useState('');
  /** The game whose site is being chosen: a library game, or just the typed title. */
  const [picked, setPicked] = useState<{ title: string; rom?: RommRom } | null>(null);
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
  /** `rom` (a picked library game) lists the site results for its platform first, and opens the site's only match straight away. */
  /** With RomM connected a typed search always goes to the library first; a picked game then searches its chosen site. */
  const search = (source: ProviderId | typeof LIBRARY = library ? LIBRARY : pid, query = q, rom?: RommRom) => run(async () => {
    setGuides(null); setGame(null); setLibraryErr('');
    if (source === LIBRARY) {
      const owned = await library!.searchRoms(query).catch((e: Error) => { setLibraryErr(e.message); return []; });
      setGames([]); setRoms(owned); setSearched(query);
      if (!owned.length) setPicked({ title: query });
      return;
    }
    setRoms([]); setSearched('');
    const found = (await service.searchGames(source, query, { steam: rom?.steamId })).sort((a, b) => Number(rommSlugs(b.platform).includes(rom?.platformSlug ?? '')) - Number(rommSlugs(a.platform).includes(rom?.platformSlug ?? '')));
    setGames(found);
    if (!found.length) setSearched(query);
    markOwned(found);
    if (rom && found.length === 1) await showGuides(found[0]!);
  });
  useEffect(() => { if (initial) void search(initial.pid, initial.rom.name, initial.rom); }, []);
  const showGuides = async (g: Game) => {
    setGame(g);
    const all = await service.listGuides(g);
    setTop(await service.topGuides(g));
    gamesScrollY.current = window.scrollY;
    slide('forward', () => setGuides(all), () => document.querySelector('.guides-pane'));
    window.scrollTo(0, 0);
  };
  const backToGames = () => { slide('back', () => setGuides(null), () => document.querySelector('.games-pane')); window.scrollTo(0, gamesScrollY.current); };
  const tap = (g: GuideRef) => (saved.has(guideKey(g)) ? run(() => onOpen(g)) : void service.enqueue(g));
  /** A game with a single walkthrough opens or downloads it directly; its other guides are behind the row's menu. */
  const pick = (g: Game) => run(async () => {
    const primary = (await service.listGuides(g)).find((x) => x.primary);
    if (!primary) return showGuides(g);
    if (saved.has(guideKey(primary))) return onOpen(primary);
    void service.enqueue(primary);
    onQueued();
  });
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
      {!busy && !err && !games.length && !searched && <Empty icon="search" title="Find a guide">{library ? 'Search your library, then pick a site.' : 'Pick a source and search for a game.'}</Empty>}
      {searched && (
        <section aria-label="Results">
          {!roms.length && <p className="row-meta">{libraryErr ? `Library skipped: ${libraryErr}` : 'No games found.'}</p>}
          {roms.map((r) => (
            <button key={r.id} className="row romm-row" disabled={busy} onClick={() => setPicked({ title: r.name, rom: r })}>
              <CachedThumb cacheKey={`rom:${r.id}`} url={r.coverSmallUrl} icon="videogame_asset" />
              <span className="row-main"><span className="row-title">{r.name}</span><span className="row-meta">{r.platform}</span></span>
            </button>
          ))}
          <button className="row" disabled={busy} onClick={() => setPicked({ title: searched })}>
            <span className="row-main"><span className="row-title">Search guide sites for “{searched}”</span></span><Icon name="search" />
          </button>
        </section>
      )}
      {picked && <SourceSheet title={picked.title} sources={sources} onClose={() => setPicked(null)} onPick={(source) => { setPicked(null); setPid(source); setQ(picked.title); void search(source, picked.title, picked.rom); }} />}
      <div className="panes">
        {games.length > 0 && (
          <section className="games-pane" aria-label="Games">
            {games.map((g) => (
              <div key={g.id} className="game-row" onContextMenu={(e) => { e.preventDefault(); if (!busy) void run(() => showGuides(g)); }}>
                <button className="row" aria-current={game?.id === g.id ? 'true' : undefined} disabled={busy} onClick={() => pick(g)}>
                  <span className="row-main"><span className="row-title">{g.title}</span></span>
                  {owned.has(g.id) && <span className="chip ok"><Icon name="check" />In Library</span>}
                  {g.platform && <span className="chip">{g.platform}</span>}
                </button>
                <button className="icon-btn more" disabled={busy} onClick={() => run(() => showGuides(g))} aria-label={`${g.title} guides`}><Icon name="more_vert" /></button>
              </div>
            ))}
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

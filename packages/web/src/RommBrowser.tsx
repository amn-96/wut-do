import type { ProviderId, RommClient, RommCollection, RommPlatform, RommRom, RommScope } from '@wutdo/core';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from './Icon';
import { slide } from './transition';
import { CachedThumb, SourceSheet, Thumb } from './RommParts';
import { Empty, Notice, TopBar, useGuard } from './ui';
import { onBack } from './back';

type Level =
  | { kind: 'root' }
  | { kind: 'platforms' }
  | { kind: 'collections' }
  | { kind: 'roms'; title: string; scope: RommScope; showPlatform: boolean };

const levelKey = (l: Level) => (l.kind === 'roms' ? `roms:${JSON.stringify(l.scope)}` : l.kind);
const title = (l: Level) => (l.kind === 'root' ? 'RomM' : l.kind === 'platforms' ? 'Platforms' : l.kind === 'collections' ? 'Collections' : l.title);
const PAGE = 60;

interface Lists { platforms?: RommPlatform[]; collections?: RommCollection[]; roms?: { items: RommRom[]; total: number } }

const Row = ({ thumb, name, meta, chevron, onClick }: { thumb: ReactNode; name: string; meta?: string; chevron?: boolean; onClick: () => void }) => (
  <button className="row romm-row" onClick={onClick}>
    {thumb}
    <span className="row-main"><span className="row-title">{name}</span>{meta && <span className="row-meta">{meta}</span>}</span>
    {chevron && <Icon name="chevron_right" />}
  </button>
);

/**
 * The RomM library as a drill-down list: Platforms or Collections, then their games. Picking a game asks which guide site to
 * search it on. Stays mounted while Add Game is open (`shown` false) so going back returns to the same list and scroll spot.
 */
export function RommBrowser({ client, shown, sources, onSearch, onClose }: {
  client: RommClient;
  shown: boolean;
  sources: Array<{ id: ProviderId; name: string }>;
  onSearch: (pid: ProviderId, rom: RommRom) => void;
  onClose: () => void;
}) {
  const [stack, setStack] = useState<Level[]>([{ kind: 'root' }]);
  const [lists, setLists] = useState<Record<string, Lists>>({});
  const [picked, setPicked] = useState<RommRom | null>(null);
  const [loading, setLoading] = useState(false);
  const { err, guard, retry } = useGuard();
  const scroller = useRef<HTMLDivElement>(null);
  const scrolls = useRef<Record<string, number>>({});
  const sentinel = useRef<HTMLDivElement>(null);
  const level = stack.at(-1)!;
  const key = levelKey(level);
  const current = lists[key] ?? {};

  const load = (more = false) => guard(async () => {
    setLoading(true);
    try {
      let next: Lists;
      if (level.kind === 'platforms') next = { platforms: await client.platforms() };
      else if (level.kind === 'collections') next = { collections: await client.collections() };
      else if (level.kind === 'roms') {
        const page = await client.roms(level.scope, more ? current.roms!.items.length : 0, PAGE);
        next = { roms: { items: [...(more ? current.roms!.items : []), ...page.items], total: page.total } };
      } else return;
      setLists((all) => ({ ...all, [key]: next }));
    } finally { setLoading(false); }
  });
  const loaded = level.kind === 'root' || Object.keys(current).length > 0;
  useEffect(() => { if (!loaded) void load(); }, [key]);

  const canLoadMore = !!current.roms && current.roms.items.length < current.roms.total && !loading && !err;
  useEffect(() => {
    if (!canLoadMore || !sentinel.current) return;
    const seen = new IntersectionObserver(([entry]) => { if (entry!.isIntersecting) void load(true); }, { root: scroller.current, rootMargin: '400px' });
    seen.observe(sentinel.current);
    return () => seen.disconnect();
  }, [canLoadMore, key, current.roms?.items.length]);

  // display:none drops a scroller's position, so restore each level's from what onScroll recorded.
  useLayoutEffect(() => { if (shown && scroller.current) scroller.current.scrollTop = scrolls.current[key] ?? 0; }, [shown, key, loaded]);

  const pane = () => scroller.current!.querySelector('.romm-list');
  const push = (l: Level) => { delete scrolls.current[levelKey(l)]; slide('forward', () => setStack([...stack, l]), pane); };
  const back = () => (stack.length > 1 ? slide('back', () => setStack(stack.slice(0, -1)), pane) : onClose());
  const latestBack = useRef(back);
  latestBack.current = back;
  useEffect(() => {
    if (!shown || picked) return;
    return onBack(() => latestBack.current());
  }, [shown, picked]);

  return (
    <div ref={scroller} className="page romm" hidden={!shown} onScroll={(e) => { scrolls.current[key] = e.currentTarget.scrollTop; }}>
      <TopBar title={title(level)} onBack={back} />
      <main className="screen romm-list">
        <Notice err={err} onRetry={retry} />
        {level.kind === 'root' && (
          <>
            <Row thumb={<Thumb icon="stadia_controller" />} name="Platforms" chevron onClick={() => push({ kind: 'platforms' })} />
            <Row thumb={<Thumb icon="collections_bookmark" />} name="Collections" chevron onClick={() => push({ kind: 'collections' })} />
          </>
        )}
        {!loaded && !err && <div className="skeleton" aria-busy="true">{[0, 1, 2, 3, 4].map((i) => <div key={i} />)}</div>}
        {current.platforms?.map((p) => (
          <Row key={p.id} thumb={<CachedThumb cacheKey={`platform:${p.id}`} url={p.logoUrl} icon="stadia_controller" fit="contain" />} name={p.name} meta={`${p.romCount} games`} chevron
            onClick={() => push({ kind: 'roms', title: p.name, scope: { platformId: p.id }, showPlatform: false })} />
        ))}
        {current.collections?.map((c) => (
          <Row key={`${c.smart}${c.id}`} thumb={<CachedThumb cacheKey={`collection:${c.smart}:${c.id}`} url={c.coverUrl} icon="collections_bookmark" />} name={c.name} meta={`${c.romCount} games${c.smart ? ' · smart' : ''}`} chevron
            onClick={() => push({ kind: 'roms', title: c.name, scope: { collectionId: c.id, smart: c.smart }, showPlatform: true })} />
        ))}
        {current.collections?.length === 0 && <Empty icon="collections_bookmark" title="No collections" />}
        {current.roms?.items.map((r) => (
          <Row key={r.id} thumb={<CachedThumb cacheKey={`rom:${r.id}`} url={r.coverSmallUrl} icon="videogame_asset" />} name={r.name} meta={level.kind === 'roms' && level.showPlatform ? r.platform : undefined} onClick={() => setPicked(r)} />
        ))}
        {current.roms?.items.length === 0 && <Empty icon="videogame_asset" title="No games" />}
        {canLoadMore && <div ref={sentinel} className="skeleton" aria-busy="true"><div /></div>}
      </main>
      {picked && <SourceSheet title={picked.name} sources={sources} onClose={() => setPicked(null)} onPick={(pid) => { setPicked(null); onSearch(pid, picked); }} />}
    </div>
  );
}

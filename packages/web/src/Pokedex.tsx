import { DEX_GAMES, type DexLearnedMove, type DexPack, PAPER_INK, TYPE_COLOURS, dexDetail, dexList } from '@wutdo/core';
import { type CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { onBack as onSystemBack } from './back';
import { useDexPack } from './dexStore';
import { Icon } from './Icon';
import { ScrubBar } from './ScrubBar';
import type { Settings } from './settings';
import { Empty, Notice, Select, TopBar } from './ui';

const GAME_OPTIONS = DEX_GAMES.map(({ id, name }) => ({ id, label: name }));
const number = (id: number) => `#${String(id).padStart(3, '0')}`;
/** The highest a base stat goes (Blissey's HP). */
const STAT_MAX = 255;
/** More forms than this would push the stats off a 640x480 screen as chips. */
const MAX_FORM_CHIPS = 3;

/** The number of the first Pokémon on the top line of the list once `box` is scrolled to `top`; a line counts while half of it shows. */
export function numberAt(top: number, box: HTMLElement) {
  const rows = box.querySelectorAll<HTMLElement>('.dex-browse:not([hidden]) .dex-row');
  // The page's rect already moves with its scroll, and its top bar covers the list.
  const origin = box.getBoundingClientRect().top - (box === document.documentElement ? 0 : box.scrollTop);
  const covered = box.querySelector<HTMLElement>('.dex > .top-bar')?.offsetHeight ?? 0;
  let low = 0, high = rows.length - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    const row = rows[mid]!.getBoundingClientRect();
    if ((row.top + row.bottom) / 2 - origin > top + covered) high = mid;
    else low = mid + 1;
  }
  return rows[low]?.querySelector('small')!.textContent ?? undefined;
}

/** The battle cards' fills: the dark app theme takes the grey reader's colour, the light one paper's. */
const typeFill = (type: string) => {
  // Curse's "???" type before Gen 5 has no colour of its own.
  const [dark, , light] = TYPE_COLOURS[type] ?? TYPE_COLOURS.Normal!;
  return { '--type-dark': dark, '--type-light': light, '--type-ink': PAPER_INK } as CSSProperties;
};
const Types = ({ types }: { types: string[] }) => <span className="dex-types">{types.map((type) => <span key={type} className="chip dex-type" style={typeFill(type)}>{type}</span>)}</span>;

const MoveRows = ({ moves }: { moves: DexLearnedMove[] }) => moves.map((move) => (
  <div key={`${move.tag}${move.name}`} className="dex-move">
    <small>{move.tag}</small>
    <b>{move.name}</b>
    <Types types={[move.type]} />
    <small>{move.category} · Power {move.power ?? '—'} · Acc {move.accuracy ?? '—'} · PP {move.pp ?? '—'}</small>
  </div>
));
const FOLDED_MOVES = [['machine', 'TM/HM'], ['egg', 'Egg'], ['tutor', 'Tutor']] as const;

function Detail({ pack, gameId, id, onPick }: { pack: DexPack; gameId: string; id: number; onPick: (name: string) => void }) {
  const { sprite, forms, chain } = useMemo(() => dexDetail(pack, gameId, id), [pack, gameId, id]);
  const [formLabel, setFormLabel] = useState('');
  const form = forms.find((f) => f.label === formLabel) ?? forms[0]!;
  const species = (end: { id: number; name: string }) => <button className={`chip-btn${end.id === id ? ' on' : ''}`} onClick={() => onPick(end.name)}>{end.name}</button>;
  return (
    <div className="dex-detail">
      <section>
        <img className="dex-sprite" src={sprite} alt="" />
        {forms.length > MAX_FORM_CHIPS
          ? <div className="dex-forms"><Select label="Form" value={form.label} options={forms.map((f) => ({ id: f.label, label: f.label || 'Standard' }))} onChange={setFormLabel} /></div>
          : forms.length > 1 && <div className="dex-forms">{forms.map((f) => <button key={f.label} className={`chip-btn${f === form ? ' on' : ''}`} aria-pressed={f === form} onClick={() => setFormLabel(f.label)}>{f.label || 'Standard'}</button>)}</div>}
        <Types types={form.types} />
        {form.note && <p className="note">{form.note}</p>}
        <table className="dex-stats">
          <tbody>
            {form.stats.map((s) => <tr key={s.label}><th>{s.label}</th><td>{s.value}</td><td><div className="meter"><div style={{ width: `${(s.value / STAT_MAX) * 100}%` }} /></div></td></tr>)}
            <tr><th>Total</th><td>{form.total}</td><td /></tr>
          </tbody>
        </table>
        {form.abilities.length > 0 && <><h2>Abilities</h2><p>{form.abilities.map((a) => (a.hidden ? `${a.name} (hidden)` : a.name)).join(' · ')}</p></>}
      </section>
      <section>
        <h2>Evolution</h2>
        {chain.length === 0 && <p className="note">Does not evolve in this game.</p>}
        {chain.map((edge) => (
          <div key={`${edge.to.id}${edge.form}`} className="dex-edge">
            <div>{species(edge.from)}<Icon name="arrow_forward" />{species(edge.to)}</div>
            {edge.form && <small>{edge.form}</small>}
            {edge.methods.map((method) => <p key={method}>{method}</p>)}
          </div>
        ))}
      </section>
      <section className="dex-moves">
        <h2>Level-up moves</h2>
        {form.moves.level.length ? <MoveRows moves={form.moves.level} /> : <p className="note">None listed for this {forms.length > 1 ? 'form' : 'Pokémon'} in this game.</p>}
        {FOLDED_MOVES.map(([method, title]) => form.moves[method].length > 0 && (
          <details key={method}><summary>{title} moves ({form.moves[method].length})</summary><MoveRows moves={form.moves[method]} /></details>
        ))}
      </section>
    </div>
  );
}

/** What the screen and the reader's panel tab are showing, held by whoever hosts them. */
export interface DexView {
  gameId: string;
  onGame: (id: string) => void;
  /** The open species by name; kept while the picked game lacks it. */
  picked?: string;
  onPick: (name?: string) => void;
}

function useDex({ gameId, picked }: DexView) {
  const { pack, err, retry } = useDexPack();
  const species = useMemo(() => (pack ? dexList(pack, gameId) : []), [pack, gameId]);
  const open = species.find((s) => s.name === picked);
  return { pack, err, retry, species, open };
}

const GameSelect = ({ gameId, onGame }: DexView) => <div className="dex-game"><Select label="Game" value={gameId} options={GAME_OPTIONS} onChange={onGame} /></div>;

/** The searchable list or the open species. Scrolls the panel it is in, or else the page. */
function DexBody({ dex: { pack, err, retry, species, open }, view: { gameId, picked, onPick } }: { dex: ReturnType<typeof useDex>; view: DexView }) {
  const [query, setQuery] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const listY = useRef(0);
  const scroller = () => root.current!.closest('.panel-body') ?? document.documentElement;
  const wanted = query.trim().toLowerCase();
  const shown = species.filter((s) => s.name.toLowerCase().includes(wanted) || String(s.id) === wanted.replace(/^#?0*/, ''));
  const pick = (name: string) => { if (!open) listY.current = scroller().scrollTop; onPick(name); };
  useEffect(() => { scroller().scrollTop = open ? 0 : listY.current; }, [open?.id]);
  // Rebuilding every row takes seconds on a handheld, so the list stays mounted, hidden, while a species is open.
  const rows = useMemo(() => shown.map((s) => <button key={s.id} className="dex-row" onClick={() => pick(s.name)}><img className="dex-sprite" src={s.sprite} alt="" /><small>{number(s.id)}</small><b>{s.name}</b><Types types={s.types} /></button>), [species, wanted]);

  return (
    <div className="dex-body" ref={root}>
      <Notice err={err} onRetry={retry} />
      {pack && open && <Detail key={open.id} pack={pack} gameId={gameId} id={open.id} onPick={pick} />}
      {pack && (
        <div className="dex-browse" hidden={!!open}>
          {picked && <p className="note">{picked} is not in {DEX_GAMES.find((g) => g.id === gameId)!.name}.</p>}
          <div className="field">
            <Icon name="search" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or number" aria-label="Search Pokémon" />
          </div>
          <div className="dex-list">{rows}</div>
          {shown.length === 0 && <Empty icon="filter_list_off" title="Nothing matches" />}
        </div>
      )}
    </div>
  );
}

export function Pokedex({ settings, onClose, ...chosen }: Omit<DexView, 'picked' | 'onPick'> & { settings: Settings; onClose: () => void }) {
  const [picked, onPick] = useState<string>();
  const view = { ...chosen, picked, onPick };
  const dex = useDex(view);
  const { pack, open } = dex;
  const back = () => (open ? onPick(undefined) : onClose());
  useEffect(() => onSystemBack(back), [!!open, onClose]);
  return (
    <main className={`dex ${settings.scrollbarSide}`}>
      <TopBar title={open ? `${number(open.id)} ${open.name}` : 'Pokédex'} onBack={back}>{pack && <GameSelect {...view} />}</TopBar>
      <DexBody dex={dex} view={view} />
      <ScrubBar side={settings.scrollbarSide} hidden={false} scrollOnRelease={settings.lowPerf} labelAt={numberAt} />
    </main>
  );
}

/** The reader panel's Pokédex: the same content under a header that fits the panel. */
export function DexTab(view: DexView) {
  const dex = useDex(view);
  const { pack, open } = dex;
  return (
    <div className="dex-tab">
      {pack && <GameSelect {...view} />}
      {open && (
        <header>
          <button className="icon-btn" onClick={() => view.onPick(undefined)} aria-label="All Pokémon"><Icon name="arrow_back" /></button>
          <h2>{number(open.id)} {open.name}</h2>
        </header>
      )}
      <DexBody dex={dex} view={view} />
    </div>
  );
}

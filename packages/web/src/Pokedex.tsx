import { DEX_GAMES, DEX_VERSION, type DexPack, type HttpClient, dexDetail, dexList, downloadPokedex } from '@wutdo/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { onBack as onSystemBack } from './back';
import { Icon } from './Icon';
import { IndexedDbStateStore } from './idbStore';
import { Empty, Notice, ProgressMeter, Select, TopBar, useGuard } from './ui';

const packs = new IndexedDbStateStore<DexPack & { key: string }>('dex:');
const GAME_OPTIONS = DEX_GAMES.map(({ id, name }) => ({ id, label: name }));
const number = (id: number) => `#${String(id).padStart(3, '0')}`;
/** The highest a base stat goes (Blissey's HP). */
const STAT_MAX = 255;
/** More forms than this would push the stats off a 640x480 screen as chips. */
const MAX_FORM_CHIPS = 3;

const Types = ({ types }: { types: string[] }) => <span className="dex-types">{types.map((type) => <span key={type} className={`chip dex-type ${type.toLowerCase()}`}>{type}</span>)}</span>;

function Detail({ pack, gameId, id, onPick }: { pack: DexPack; gameId: string; id: number; onPick: (id: number) => void }) {
  const { forms, chain } = useMemo(() => dexDetail(pack, gameId, id), [pack, gameId, id]);
  const [formLabel, setFormLabel] = useState('');
  const form = forms.find((f) => f.label === formLabel) ?? forms[0]!;
  const species = (end: { id: number; name: string }) => <button className={`chip-btn${end.id === id ? ' on' : ''}`} onClick={() => onPick(end.id)}>{end.name}</button>;
  return (
    <div className="dex-detail">
      <section>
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
    </div>
  );
}

export function Pokedex({ http, gameId, onGame, onClose }: { http: HttpClient; gameId: string; onGame: (id: string) => void; onClose: () => void }) {
  /** null until the stored pack has been looked up. */
  const [pack, setPack] = useState<DexPack | undefined | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number }>();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<number>();
  const listY = useRef(0);
  const { err, guard, retry } = useGuard();
  useEffect(() => { void packs.get('pack').then((stored) => setPack(stored?.version === DEX_VERSION ? stored : undefined)); }, []);
  const download = () => guard(async () => {
    try {
      const fresh = await downloadPokedex(http, (done, total) => setProgress({ done, total }));
      await packs.put({ ...fresh, key: 'pack' });
      setPack(fresh);
    } finally { setProgress(undefined); }
  });

  const species = useMemo(() => (pack ? dexList(pack, gameId) : []), [pack, gameId]);
  const wanted = query.trim().toLowerCase();
  const shown = species.filter((s) => s.name.toLowerCase().includes(wanted) || String(s.id) === wanted.replace(/^#?0*/, ''));
  // A species the newly picked game lacks falls back to the list.
  const open = species.find((s) => s.id === picked);
  const pick = (id: number) => { if (!open) listY.current = window.scrollY; setPicked(id); };
  const back = () => (open ? setPicked(undefined) : onClose());
  useEffect(() => onSystemBack(back), [!!open, onClose]);
  // Braces: scrollTo returns a promise in current Chromium, which React would take for a cleanup.
  useEffect(() => { window.scrollTo(0, open ? 0 : listY.current); }, [open?.id]);

  return (
    <main className="dex">
      <TopBar title={open ? `${number(open.id)} ${open.name}` : 'Pokédex'} onBack={back}>
        {pack && <div className="dex-game"><Select label="Game" value={gameId} options={GAME_OPTIONS} onChange={onGame} /></div>}
      </TopBar>
      {pack === undefined && (
        <>
          <Empty icon="download" title="Pokédex not downloaded">Stats, types, abilities and evolutions for each game, kept on this device for offline use.</Empty>
          <div className="dex-download">
            {progress ? <><p>Downloading {progress.done} / {progress.total}</p><ProgressMeter {...progress} /></> : <button className="filled" onClick={download}>Download</button>}
          </div>
        </>
      )}
      <Notice err={err} onRetry={retry} />
      {pack && open && <Detail key={open.id} pack={pack} gameId={gameId} id={open.id} onPick={pick} />}
      {pack && !open && (
        <>
          <div className="field">
            <Icon name="search" />
            <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Name or number" aria-label="Search Pokémon" />
          </div>
          <div className="dex-list">
            {shown.map((s) => <button key={s.id} className="dex-row" onClick={() => pick(s.id)}><small>{number(s.id)}</small><b>{s.name}</b><Types types={s.types} /></button>)}
          </div>
          {shown.length === 0 && <Empty icon="filter_list_off" title="Nothing matches" />}
        </>
      )}
    </main>
  );
}

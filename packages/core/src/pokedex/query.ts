import { REGIONAL } from './build';
import { DEX_PATCHES } from './patches';
import type { DexEvolution, DexForm, DexPack, DexSpecies } from './types';

/** A correction to `species` in `games`, for the form labelled `form` or else the ordinary one: how it is evolved into, an ability it did not have, or a note on the form. */
export interface DexPatch { id: string; species: string; form?: string; games: string[]; remove?: string; add?: string; removeAbility?: string; note?: string }

export const applyPatch = (methods: string[], { remove, add }: DexPatch) => [...methods.filter((method) => method !== remove), ...(add ? [add] : [])];

export interface DexGame {
  id: string;
  name: string;
  gen: number;
  /** Matches what `dexGameFor` leaves of a title: one of its versions or both. */
  title: RegExp;
  /** Its version groups, expansions included. */
  groups: number[];
  /** Its own evolution methods say nothing about other games (side series and remakes). */
  apart?: boolean;
  /** No abilities in these games. */
  noAbilities?: boolean;
  /** Species by number, where the game has only a few of its generation's. */
  has?: (species: number, pack: DexPack) => boolean;
}

export const DEX_GAMES: DexGame[] = [
  { id: 'rb', name: 'Red / Blue', gen: 1, title: /^(red|blue)( blue)?$/, groups: [1] },
  { id: 'y', name: 'Yellow', gen: 1, title: /^yellow( special pikachu edition)?$/, groups: [2] },
  { id: 'gs', name: 'Gold / Silver', gen: 2, title: /^(gold|silver)( silver)?$/, groups: [3] },
  { id: 'c', name: 'Crystal', gen: 2, title: /^crystal$/, groups: [4] },
  { id: 'rs', name: 'Ruby / Sapphire', gen: 3, title: /^(ruby|sapphire)( sapphire)?$/, groups: [5] },
  { id: 'e', name: 'Emerald', gen: 3, title: /^emerald$/, groups: [6] },
  { id: 'frlg', name: 'FireRed / LeafGreen', gen: 3, title: /^(fire ?red|leaf ?green)( leaf ?green)?$/, groups: [7] },
  { id: 'dp', name: 'Diamond / Pearl', gen: 4, title: /^(diamond|pearl)( pearl)?$/, groups: [8] },
  { id: 'pt', name: 'Platinum', gen: 4, title: /^platinum$/, groups: [9] },
  { id: 'hgss', name: 'HeartGold / SoulSilver', gen: 4, title: /^(heart ?gold|soul ?silver)( soul ?silver)?$/, groups: [10] },
  { id: 'bw', name: 'Black / White', gen: 5, title: /^(black|white)( white)?$/, groups: [11] },
  { id: 'b2w2', name: 'Black 2 / White 2', gen: 5, title: /^(black 2|white 2)( white 2)?$/, groups: [14] },
  { id: 'xy', name: 'X / Y', gen: 6, title: /^(x|y)( y)?$/, groups: [15] },
  { id: 'oras', name: 'Omega Ruby / Alpha Sapphire', gen: 6, title: /^(omega ruby|alpha sapphire)( alpha sapphire)?$/, groups: [16] },
  { id: 'sm', name: 'Sun / Moon', gen: 7, title: /^(sun|moon)( moon)?$/, groups: [17] },
  { id: 'usum', name: 'Ultra Sun / Ultra Moon', gen: 7, title: /^ultra (sun|moon)( (ultra )?moon)?$/, groups: [18] },
  { id: 'lgpe', name: "Let's Go Pikachu / Eevee", gen: 7, title: /^lets go (pikachu|eevee)( (lets go )?eevee)?$/, groups: [19], apart: true, noAbilities: true, has: (n) => n <= 151 || n === 808 || n === 809 },
  { id: 'swsh', name: 'Sword / Shield', gen: 8, title: /^(sword|shield)( shield)?$/, groups: [20, 21, 22] },
  { id: 'bdsp', name: 'Brilliant Diamond / Shining Pearl', gen: 8, title: /^(brilliant diamond|shining pearl)( shining pearl)?$/, groups: [23], apart: true, has: (n) => n <= 493 },
  { id: 'la', name: 'Legends: Arceus', gen: 8, title: /^legends arceus$/, groups: [24], apart: true, noAbilities: true, has: (n, pack) => pack.hisui.includes(n) },
  { id: 'sv', name: 'Scarlet / Violet', gen: 9, title: /^(scarlet|violet)( violet)?$/, groups: [25, 26, 27] },
  { id: 'za', name: 'Legends: Z-A', gen: 9, title: /^legends z a$/, groups: [30, 31], apart: true, noAbilities: true, has: (n, pack) => pack.za.includes(n) },
];

export const isPokemon = (title: string) => /pok[eé]mon/i.test(title.normalize('NFC'));

/** The `DEX_GAMES` id of the game a title names, in RomM's style ("Pokemon Red Version") or a guide site's; none for spin-offs and hacks. */
export function dexGameFor(title: string): string | undefined {
  if (!isPokemon(title)) return;
  const versions = title.normalize('NFD').replace(/\p{M}|['’]|\([^)]*\)|\[[^\]]*\]/gu, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ').replace(/\b(pokemon|version|and)\b/g, '').replace(/ +/g, ' ').trim();
  return DEX_GAMES.find((game) => game.title.test(versions))?.id;
}

/** Alternate forms that not every later game has, by form identifier. */
const FORM_GAMES: Array<[form: RegExp, games: string]> = [
  [/(^|-)mega(-|$)/, 'xy oras sm usum lgpe za'],
  [/^primal$/, 'oras sm usum za'],
  [/^alola/, 'sm usum lgpe swsh la sv za'],
  [/^galar/, 'swsh sv za'],
  [/^hisui/, 'la sv za'],
  [/^paldea/, 'sv'],
  [/^ash$/, 'sm usum'],
  [/^eternal$/, 'xy oras sm usum za'],
  [/^ultra$/, 'usum'],
  [/^starter$/, 'lgpe'],
  [/^eternamax$/, 'swsh'],
  // In Gen 3 Deoxys's form is set by the game: FireRed and LeafGreen have Attack and Defense.
  [/^speed$/, 'e dp pt hgss bw b2w2 xy oras sm usum swsh bdsp la sv za'],
];

function hasForm(game: DexGame, species: number, form: DexForm): boolean {
  // Hisui has Alolan forms of Vulpix and Ninetales only.
  if (game.id === 'la' && form.id === 'alola') return species === 37 || species === 38;
  return FORM_GAMES.find(([pattern]) => pattern.test(form.id))?.[1].split(' ').includes(game.id) ?? true;
}

const STATS = ['HP', 'Attack', 'Defense', 'Sp. Atk', 'Sp. Def', 'Speed'];
const SPECIAL = 9;
const STATUS_CLASS = 1, PHYSICAL_CLASS = 2;
/** Type ids up to Steel's are physical before Gen 4, the rest special. */
const LAST_PHYSICAL_TYPE = 9;

/** The game, and which species and forms exist in it. */
function inGame(pack: DexPack, gameId: string) {
  const game = DEX_GAMES.find((g) => g.id === gameId)!;
  const latestOrder = Math.max(...game.groups.map((g) => pack.groupOrder[g]!));
  const released = (group: number) => pack.groupOrder[group]! <= latestOrder;
  const forms = (species: DexSpecies) => species.forms.filter((form) => released(form.since) && (!form.label || hasForm(game, species.id, form)));
  const exists = (species: DexSpecies) => (game.has?.(species.id, pack) ?? true) && released(species.forms[0]!.since);
  return { game, latestOrder, released, forms, exists };
}

/** A past value applies to its generation and all before it, so the earliest one not yet over wins. */
const asOf = <T extends [number, ...unknown[]]>(past: T[], gen: number): T | undefined => past.filter(([until]) => until >= gen).sort((a, b) => a[0] - b[0])[0];

function formAt(pack: DexPack, form: DexForm, game: DexGame) {
  const types = asOf(form.past.types, game.gen)?.[1] ?? form.types;
  const statAt = (id: number) => asOf(form.past.stats.filter((s) => s[1] === id), game.gen)?.[2];
  const current = STATS.map((label, i) => ({ label, value: statAt(i + 1) ?? form.stats[i]! }));
  const stats = game.gen === 1 ? [...current.slice(0, 3), { label: 'Special', value: statAt(SPECIAL)! }, current[5]!] : current;
  const slots = new Map(form.abilities.map(([slot, ability, hidden]) => [slot, { ability, hidden }]));
  for (const slot of new Set(form.past.abilities.map((a) => a[1]))) {
    const old = asOf(form.past.abilities.filter((a) => a[1] === slot), game.gen);
    if (old) slots.set(slot, { ability: old[2], hidden: old[3] });
  }
  return {
    label: form.label,
    types: types.map((id) => pack.types[id]!),
    stats,
    total: stats.reduce((sum, s) => sum + s.value, 0),
    abilities: game.gen < 3 || game.noAbilities ? [] : [...slots].sort((a, b) => a[0] - b[0]).filter(([, a]) => a.ability && (game.gen >= 5 || !a.hidden)).map(([, a]) => ({ name: pack.abilities[a.ability]!, hidden: a.hidden })),
  };
}

/**
 * PokeAPI tags a method with the version group that introduced or changed it, and marks the current mainline one as default.
 * A game gets the latest default at or before it plus its own rows; before any default, the latest rows at or before it.
 * `apart` games count only for themselves, unless nothing else explains the evolution.
 */
function methodsFor(pack: DexPack, game: DexGame, released: (group: number) => boolean, rows: DexEvolution[]): string[] {
  const own = rows.filter((row) => game.groups.includes(row.group));
  const apartGame = (group: number) => DEX_GAMES.find((g) => g.apart && g.groups.includes(group));
  const known = rows.filter((row) => released(row.group) && (game.groups.includes(row.group) || !apartGame(row.group)));
  const latest = (from: DexEvolution[]) => {
    const order = Math.max(...from.map((row) => pack.groupOrder[row.group]!));
    return from.filter((row) => pack.groupOrder[row.group] === order);
  };
  const defaults = latest(known.filter((row) => row.isDefault));
  // Legends: Arceus has no held items, and an own row with the same trigger replaces the mainline one.
  const inherited = defaults.filter((row) => !own.some((o) => o.trigger === row.trigger) && !(game.id === 'la' && own.length && row.holdsItem));
  const friendship = game.gen < 8 ? '220' : '160';
  const chosen = defaults.length ? [...inherited, ...own] : latest(known);
  const methods = chosen.length ? chosen.map((row) => row.method) : rows.filter((row) => released(row.group)).map((row) => `${row.method} (${apartGame(row.group)!.name})`);
  return [...new Set(methods.map((method) => method.replace('{friendship}', friendship)))];
}

export interface DexLearnedMove {
  /** When or from what it is learned (`Lv 7`, `TM24`); none for egg and tutor moves. */
  tag?: string;
  name: string;
  type: string;
  category: 'Physical' | 'Special' | 'Status';
  power?: number;
  accuracy?: number;
  pp?: number;
}

function moveAt(pack: DexPack, id: number, game: DexGame, latestOrder: number): DexLearnedMove {
  const move = pack.moves[id]!;
  // A change holds the values from before it, so the earliest one still to come wins.
  const later = move.past.filter(([group]) => pack.groupOrder[group]! > latestOrder).sort((a, b) => pack.groupOrder[a[0]]! - pack.groupOrder[b[0]]!);
  const was = (column: 1 | 2 | 3 | 4) => later.find((change) => change[column])?.[column];
  const type = was(1) ?? move.type;
  const physical = game.gen < 4 ? type <= LAST_PHYSICAL_TYPE : move.category === PHYSICAL_CLASS;
  return { name: move.name, type: pack.types[type]!, category: move.category === STATUS_CLASS ? 'Status' : physical ? 'Physical' : 'Special', power: was(2) ?? move.power, pp: was(3) ?? move.pp, accuracy: was(4) ?? move.accuracy };
}

/** A species' moves in a game, for one of its forms. */
function movesIn(pack: DexPack, { game, latestOrder, forms }: ReturnType<typeof inGame>, family: DexSpecies[]) {
  const machines: Record<number, string> = Object.assign({}, ...game.groups.map((group) => pack.machines[group]));
  const learnOf = (form: DexForm) => game.groups.map((group) => form.learn[group]).find(Boolean);
  // Megas and the like have no list of their own; a regional form without one is missing from the game, not the same as the ordinary one.
  const listsOf = (species: DexSpecies, form: DexForm) => (learnOf(form) ?? (REGIONAL.test(form.id) ? undefined : learnOf(species.forms[0]!)))?.map((at) => pack.learnsets[at]!);
  const move = (id: number, tag?: string): DexLearnedMove => ({ tag, ...moveAt(pack, id, game, latestOrder) });
  const byName = (ids: number[]) => ids.map((id) => move(id)).sort((a, b) => a.name.localeCompare(b.name));

  /** Egg moves are listed for the stage that hatches, so a later one takes its ancestor's. */
  const eggs = (species: DexSpecies, label: string): number[] => {
    const own = listsOf(species, forms(species).find((f) => f.label === label) ?? forms(species)[0]!)?.[2];
    const parent = family.find((s) => s.id === species.from);
    return own?.length || !parent ? own ?? [] : eggs(parent, label);
  };

  return (species: DexSpecies, form: DexForm) => {
    const [level = [], machine = [], , tutor = []] = listsOf(species, form) ?? [];
    return {
      level: Array.from({ length: level.length / 2 }, (_, i) => {
        const at = level[i * 2]!;
        return move(level[i * 2 + 1]!, at < 0 ? 'Recall' : at === 0 ? 'Evo' : `Lv ${at}`);
      }),
      machine: machine.map((id) => move(id, machines[id] ?? 'TM')).sort((a, b) => a.tag!.localeCompare(b.tag!, undefined, { numeric: true })),
      egg: listsOf(species, form) ? byName(eggs(species, form.label)) : [],
      tutor: byName(tutor),
    };
  };
}

export function dexList(pack: DexPack, gameId: string) {
  const { game, forms, exists } = inGame(pack, gameId);
  return pack.species.filter(exists).map((species) => ({ id: species.id, name: species.name, sprite: species.sprite, types: formAt(pack, forms(species)[0]!, game).types }));
}

export function dexDetail(pack: DexPack, gameId: string, id: number, patches = DEX_PATCHES) {
  const scope = inGame(pack, gameId);
  const { game, released, forms, exists } = scope;
  const species = pack.species.find((s) => s.id === id)!;
  const family = pack.species.filter((s) => s.chain === species.chain && exists(s));
  const patchesFor = (name: string, form = '') => patches.filter((p) => p.species === name && (p.form ?? '') === form && p.games.includes(gameId));
  const chain = family.flatMap((to) => {
    const from = family.find((s) => s.id === to.from);
    if (!from) return [];
    const regions = new Set([from, to].flatMap(forms).map((f) => f.label));
    return [...new Set(to.evolutions.map((e) => e.form))].filter((form) => !form || regions.has(form)).flatMap((form) => {
      const upstream = methodsFor(pack, game, released, to.evolutions.filter((e) => e.form === form));
      const methods = patchesFor(to.name, form).reduce(applyPatch, upstream);
      return methods.length ? [{ from: { id: from.id, name: from.name }, to: { id: to.id, name: to.name }, form, methods }] : [];
    });
  });
  const removed = patchesFor(species.name).map((p) => p.removeAbility);
  const available = forms(species);
  const listed = available.map((form) => formAt(pack, form, game));
  // Without abilities, forms with the same types and stats differ only in what they evolve into, if at all.
  const traits = listed.map((form) => JSON.stringify([form.types, form.stats]));
  const distinct = game.noAbilities ? listed.filter((_, i) => available[i]!.evolves || traits.indexOf(traits[i]!) === i) : listed;
  const moves = movesIn(pack, scope, family);
  const shown = distinct.map((form) => ({
    ...form,
    moves: moves(species, available[listed.indexOf(form)]!),
    abilities: form.label ? form.abilities : form.abilities.filter((a) => !removed.includes(a.name)),
    note: patchesFor(species.name, form.label).find((p) => p.note)?.note,
  }));
  return { id, name: species.name, sprite: species.sprite, forms: shown, chain };
}

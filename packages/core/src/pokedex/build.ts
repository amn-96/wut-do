import type { DexForm, DexMove, DexPack } from './types';

export const POKEAPI_COMMIT = 'acf7a9d3a061c6865648e8dc6ce970ae664962fc';
export const SPRITES_COMMIT = '98a4cf94388cbe17071e060640be8a217a1c7a93';
/** Each generation's last species and its sprites in PokeAPI/sprites. Later ones have no still in-game set, so they take the repo's default. */
const SPRITE_SETS: Array<[last: number, folder: string]> = [
  [151, 'versions/generation-i/red-blue/transparent/'],
  [251, 'versions/generation-ii/crystal/transparent/'],
  [386, 'versions/generation-iii/emerald/'],
  [493, 'versions/generation-iv/platinum/'],
  [649, 'versions/generation-v/black-white/'],
  [721, 'versions/generation-vi/x-y/'],
  [Infinity, ''],
];
export const spriteUrl = (id: number) => `https://raw.githubusercontent.com/PokeAPI/sprites/${SPRITES_COMMIT}/sprites/pokemon/${SPRITE_SETS.find(([last]) => id <= last)![1]}${id}.png`;

export const DEX_FILES = [
  'version_groups', 'pokemon', 'pokemon_species', 'pokemon_species_names', 'pokemon_dex_numbers', 'pokemon_forms', 'pokemon_form_names',
  'pokemon_stats', 'pokemon_stats_past', 'pokemon_types', 'pokemon_types_past', 'pokemon_form_types', 'pokemon_abilities', 'pokemon_abilities_past',
  'type_names', 'ability_names', 'item_names', 'move_names', 'location_names', 'pokemon_evolution',
  'pokemon_moves', 'moves', 'move_changelog', 'machines', 'items',
] as const;
export type DexCsv = Record<(typeof DEX_FILES)[number], string>;

const ENGLISH = '9';
export const REGIONAL = /^(alola|galar|hisui|paldea)(?!-cap)/;
type Row = Record<string, string>;

export function parseCsv(text: string): Row[] {
  const lines: string[][] = [];
  let line: string[] = [];
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^,"\r\n]*))(,|\r?\n|$)/g)) {
    line.push(quoted?.replaceAll('""', '"') ?? plain!);
    if (end === ',') continue;
    if (line.length > 1 || line[0]) lines.push(line);
    line = [];
  }
  const [header, ...body] = lines;
  return body.map((cells) => Object.fromEntries(header!.map((column, i) => [column, cells[i] ?? ''])));
}

function groupBy(rows: Row[], column: string): Map<string, Row[]> {
  const groups = new Map<string, Row[]>();
  for (const row of rows) {
    const group = groups.get(row[column]!);
    if (group) group.push(row);
    else groups.set(row[column]!, [row]);
  }
  return groups;
}

const englishNames = (rows: Row[], key: string, column = 'name') => new Map(rows.filter((row) => row.local_language_id === ENGLISH).map((row) => [row[key]!, row[column]!]));

const TIMES: Record<string, string> = { day: 'during the day', night: 'at night', dusk: 'at dusk', 'full-moon': 'under a full moon' };
const REGIONS: Record<string, string> = { '7': 'Alola', '8': 'Galar', '9': 'Hisui' };

/** `pokemon_evolution` rows carry one column per condition; this words the ones that are set. */
function describe(row: Row, name: { item: Map<string, string>; move: Map<string, string>; location: Map<string, string>; type: Map<string, string>; species: Map<string, string> }): string {
  const item = (column: string) => name.item.get(row[column]!);
  const move = name.move.get(row.used_move_id!);
  const level = row.minimum_level;
  const levelUp = level ? `Level ${level}` : 'Level up';
  // Ids from PokeAPI's evolution_triggers.csv.
  const triggers: Record<string, string> = {
    '1': levelUp,
    '2': 'Trade',
    '3': `Use ${item('trigger_item_id')}`,
    '4': `Level ${level || 20} with a free party slot and a Poké Ball`,
    '5': 'Spin around while holding a Sweet',
    '6': 'Clear the Tower of Darkness',
    '7': 'Clear the Tower of Waters',
    '8': 'Land 3 critical hits in one battle',
    '9': `Take ${row.minimum_damage_taken}+ damage without fainting`,
    '10': `${levelUp} in battle`,
    '11': `Use ${move} in Agile Style ${row.minimum_move_count} times`,
    '12': `Use ${move} in Strong Style ${row.minimum_move_count} times`,
    '13': `Take ${row.minimum_damage_taken}+ recoil damage without fainting`,
    '14': `Use ${move} ${row.minimum_move_count} times`,
    '15': 'Defeat 3 Bisharp that lead a group, then level up',
    '16': 'Level up with 999 Gimmighoul Coins',
    '17': 'Feed 400 Meltan Candy (Pokémon GO)',
  };
  const physical: Record<string, string> = { '1': 'with Attack above Defense', '-1': 'with Attack below Defense', '0': 'with Attack equal to Defense' };
  const conditions = [
    row.held_item_id && `holding ${item('held_item_id')}`,
    row.known_move_id && `knowing ${name.move.get(row.known_move_id)}`,
    row.known_move_type_id && `knowing a ${name.type.get(row.known_move_type_id)} move`,
    row.minimum_happiness && 'with {friendship}+ friendship',
    row.minimum_beauty && `with ${row.minimum_beauty}+ beauty`,
    row.minimum_affection && `with ${row.minimum_affection}+ affection hearts`,
    physical[row.relative_physical_stats!],
    row.party_species_id && `with ${name.species.get(row.party_species_id)} in the party`,
    row.party_type_id && `with a ${name.type.get(row.party_type_id)} type in the party`,
    row.trade_species_id && `for ${name.species.get(row.trade_species_id)}`,
    row.gender_id && (row.gender_id === '1' ? '(female)' : '(male)'),
    TIMES[row.time_of_day!],
    row.location_id && `at ${name.location.get(row.location_id)}`,
    row.needs_overworld_rain === '1' && 'while it rains',
    row.turn_upside_down === '1' && 'with the console upside down',
    row.needs_multiplayer === '1' && 'in multiplayer',
    row.minimum_steps && `after ${row.minimum_steps} steps outside its ball`,
    row.nature_bitmask && '(form depends on Nature)',
    row.condition_expression && '(decided by a hidden value)',
    row.region_id && REGIONS[row.region_id] && `in ${REGIONS[row.region_id]}`,
  ];
  // Alcremie's 189 spin rows differ only in which of its looks comes out.
  if (row.evolution_trigger_id === '5') return triggers['5']!;
  return [triggers[row.evolution_trigger_id!] ?? 'Special method', ...conditions.filter(Boolean)].join(' ');
}

/** pokemon_move_methods.csv ids to the slot in a form's `learn` entry; reminder moves (13) sit with the level-up ones. The others are one-off oddities. */
const LEARN_SLOTS: Record<string, number> = { '1': 0, '13': 0, '4': 1, '2': 2, '3': 3 };
const REMINDER = '13';

/** Each pokemon's moves by version group, with identical lists stored once. */
function learnsetPool(rows: Row[]) {
  const learnsets: number[][] = [];
  const pooled = new Map<string, number>();
  const pool = (list: number[]) => {
    const key = list.join();
    if (!pooled.has(key)) pooled.set(key, learnsets.push(list) - 1);
    return pooled.get(key)!;
  };
  const byPokemon = groupBy(rows.filter((row) => row.pokemon_move_method_id! in LEARN_SLOTS), 'pokemon_id');
  const learnOf = (pokemon: string): DexForm['learn'] => Object.fromEntries([...groupBy(byPokemon.get(pokemon) ?? [], 'version_group_id')].map(([group, moves]) => {
    const slot = (at: number) => moves.filter((row) => LEARN_SLOTS[row.pokemon_move_method_id!] === at);
    const level = (row: Row) => (row.pokemon_move_method_id === REMINDER ? -1 : Number(row.level));
    const leveled = slot(0).sort((a, b) => level(a) - level(b) || Number(a.order) - Number(b.order));
    const ids = (at: number) => pool([...new Set(slot(at).map((row) => Number(row.move_id)))].sort((a, b) => a - b));
    return [group, [pool([...new Set(leveled.map((row) => `${level(row)},${row.move_id}`))].flatMap((pair) => pair.split(',').map(Number))), ids(1), ids(2), ids(3)]];
  }));
  return { learnsets, learnOf };
}

/** PokeAPI's CSVs to the compact pack the apps ship. */
export function buildPokedex(csv: DexCsv): DexPack {
  const rows = (file: keyof DexCsv) => parseCsv(csv[file]);
  const name = {
    species: englishNames(rows('pokemon_species_names'), 'pokemon_species_id'),
    type: englishNames(rows('type_names'), 'type_id'),
    ability: englishNames(rows('ability_names'), 'ability_id'),
    item: englishNames(rows('item_names'), 'item_id'),
    move: englishNames(rows('move_names'), 'move_id'),
    location: englishNames(rows('location_names'), 'location_id'),
  };
  const formName = englishNames(rows('pokemon_form_names'), 'pokemon_form_id', 'form_name');
  const forms = rows('pokemon_forms');
  const speciesOf = new Map(rows('pokemon').map((row) => [row.id!, row.species_id!]));
  const regional = new Map(forms.filter((row) => REGIONAL.test(row.form_identifier!) && row.is_battle_only === '0').map((row) => [row.id!, formName.get(row.id!)!]));

  const stats = groupBy(rows('pokemon_stats'), 'pokemon_id'), pastStats = groupBy(rows('pokemon_stats_past'), 'pokemon_id');
  const types = groupBy(rows('pokemon_types'), 'pokemon_id'), pastTypes = groupBy(rows('pokemon_types_past'), 'pokemon_id');
  const abilities = groupBy(rows('pokemon_abilities'), 'pokemon_id'), pastAbilities = groupBy(rows('pokemon_abilities_past'), 'pokemon_id');

  // Arceus and Silvally forms are one `pokemon` whose type is set per form.
  const formTypes = groupBy(rows('pokemon_form_types'), 'pokemon_form_id');
  const pokemonName = englishNames(rows('pokemon_form_names'), 'pokemon_form_id', 'pokemon_name');
  const formsOf = new Map<string, DexForm[]>();
  const { learnsets, learnOf } = learnsetPool(rows('pokemon_moves'));
  const evolvingForms = new Set(rows('pokemon_evolution').map((row) => row.required_pokemon_form_id));
  /** What tells a species' forms apart, to leave out the cosmetic ones. */
  const seen = new Map<string, Set<string>>();
  const isDefault = (row: Row) => row.is_default === '1' && row.pokemon_id === speciesOf.get(row.pokemon_id!);
  const isPowerConstruct = (row: Row) => row.form_identifier!.endsWith('power-construct');
  // Default forms first, as the others are measured against them. Power Construct last, so its plain twin is the one kept where abilities don't count.
  for (const row of [...forms].sort((a, b) => Number(isDefault(b)) - Number(isDefault(a)) || Number(isPowerConstruct(a)) - Number(isPowerConstruct(b)))) {
    const pokemon = row.pokemon_id!, species = speciesOf.get(pokemon)!, id = row.form_identifier!;
    // Gigantamax and Totem forms are a size, not a form to look up.
    if (/gmax|totem/.test(id)) continue;
    const form: DexForm = {
      id,
      label: '',
      since: Number(row.introduced_in_version_group_id),
      evolves: evolvingForms.has(row.id) || undefined,
      stats: stats.get(pokemon)!.filter((s) => Number(s.stat_id) <= 6).map((s) => Number(s.base_stat)),
      types: (formTypes.get(row.id!) ?? types.get(pokemon)!).map((t) => Number(t.type_id)),
      abilities: (abilities.get(pokemon) ?? []).map((a) => [Number(a.slot), Number(a.ability_id), a.is_hidden === '1']),
      past: {
        stats: (pastStats.get(pokemon) ?? []).map((s) => [Number(s.generation_id), Number(s.stat_id), Number(s.base_stat)]),
        types: [...groupBy(pastTypes.get(pokemon) ?? [], 'generation_id')].map(([gen, slots]) => [Number(gen), slots.map((t) => Number(t.type_id))]),
        abilities: (pastAbilities.get(pokemon) ?? []).map((a) => [Number(a.generation_id), Number(a.slot), Number(a.ability_id), a.is_hidden === '1']),
      },
      learn: learnOf(pokemon),
    };
    const traits = JSON.stringify([form.stats, form.types, form.abilities]);
    // Type 10001 is Gen 4's "???" Arceus.
    if (isDefault(row)) {
      formsOf.set(species, [form]);
      seen.set(species, new Set([traits]));
    } else if (!seen.get(species)!.has(traits) && !form.types.includes(10001)) {
      seen.get(species)!.add(traits);
      const name = formName.get(row.id!) || pokemonName.get(row.id!)!;
      form.label = isPowerConstruct(row) ? `${name} (Power Construct)` : formsOf.get(species)!.some((f) => f.label === name) ? pokemonName.get(row.id!)! : name;
      formsOf.get(species)!.push(form);
    }
  }

  const evolutions = groupBy(rows('pokemon_evolution'), 'evolved_species_id');

  const dexNumbers = rows('pokemon_dex_numbers');
  const inDexes = (...ids: string[]) => dexNumbers.filter((row) => ids.includes(row.pokedex_id!)).map((row) => Number(row.species_id));

  const changes = groupBy(rows('move_changelog'), 'move_id');
  const moves: Record<string, DexMove> = Object.fromEntries(rows('moves').map((row) => [row.id!, {
    name: name.move.get(row.id!)!,
    type: Number(row.type_id),
    category: Number(row.damage_class_id),
    power: Number(row.power) || undefined,
    pp: Number(row.pp) || undefined,
    accuracy: Number(row.accuracy) || undefined,
    past: (changes.get(row.id!) ?? []).map((c) => [Number(c.changed_in_version_group_id), Number(c.type_id), Number(c.power), Number(c.pp), Number(c.accuracy)]),
  }]));
  const itemIds = new Map(rows('items').map((row) => [row.id!, row.identifier!]));
  const machines = Object.fromEntries([...groupBy(rows('machines'), 'version_group_id')].map(([group, list]) => [group, Object.fromEntries(list.map((row) => [row.move_id!, itemIds.get(row.item_id!)!.toUpperCase()]))]));

  return {
    moves,
    machines,
    learnsets,
    groupOrder: Object.fromEntries(rows('version_groups').map((row) => [row.id!, Number(row.order)])),
    types: Object.fromEntries(name.type),
    abilities: Object.fromEntries(name.ability),
    // Ids from PokeAPI's pokedexes.csv: `hisui`, then `lumiose-city` and `hyperspace`.
    hisui: inDexes('30'),
    za: inDexes('34', '35'),
    species: rows('pokemon_species').map((row) => ({
      id: Number(row.id),
      name: name.species.get(row.id!)!,
      chain: Number(row.evolution_chain_id),
      from: Number(row.evolves_from_species_id) || undefined,
      forms: formsOf.get(row.id!)!,
      evolutions: (evolutions.get(row.id!) ?? []).map((evolution) => ({
        group: Number(evolution.version_group_id),
        isDefault: evolution.is_default === '1',
        form: regional.get(evolution.required_pokemon_form_id!) ?? regional.get(evolution.evolved_pokemon_form_id!) ?? '',
        trigger: Number(evolution.evolution_trigger_id),
        holdsItem: !!evolution.held_item_id,
        method: describe(evolution, name),
      })),
    })),
  };
}

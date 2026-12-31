export interface DexForm {
  /** PokeAPI's form identifier, such as `mega-x` or `alola`. */
  id: string;
  /** Empty for the species' default form, else the form's name. */
  label: string;
  /** Version group the form first appeared in. */
  since: number;
  /** Some species evolves from this form in particular. */
  evolves?: boolean;
  /** HP, Attack, Defense, Sp. Atk, Sp. Def, Speed as of the latest games. */
  stats: number[];
  types: number[];
  /** [slot, ability id, hidden]. */
  abilities: Array<[number, number, boolean]>;
  /** Older values; each applies up to and including its generation. Stat id 9 is Gen 1's Special, ability id 0 an empty slot. */
  past: { stats: Array<[gen: number, stat: number, value: number]>; types: Array<[gen: number, types: number[]]>; abilities: Array<[gen: number, slot: number, ability: number, hidden: boolean]> };
  /** By version group: indexes into `DexPack.learnsets` for level-up, TM/HM, egg and tutor moves. */
  learn: Record<number, [level: number, machine: number, egg: number, tutor: number]>;
}

export interface DexMove {
  name: string;
  type: number;
  /** PokeAPI's damage class as of Gen 4 on: 1 status, 2 physical, 3 special. */
  category: number;
  power?: number;
  pp?: number;
  accuracy?: number;
  /** Values from before the change in a version group; 0 where that one did not change. */
  past: Array<[group: number, type: number, power: number, pp: number, accuracy: number]>;
}

export interface DexEvolution {
  group: number;
  isDefault: boolean;
  /** Regional form the method belongs to; empty for the ordinary one. */
  form: string;
  trigger: number;
  holdsItem: boolean;
  /** `{friendship}` stands for the threshold, which differs by generation. */
  method: string;
}

export interface DexSpecies {
  id: number;
  name: string;
  chain: number;
  from?: number;
  forms: DexForm[];
  evolutions: DexEvolution[];
  /** A data URL; added by the builder on the pokedex-data branch, not `buildPokedex`. */
  sprite?: string;
}

export interface DexPack {
  /** Release order of each version group. */
  groupOrder: Record<number, number>;
  types: Record<number, string>;
  abilities: Record<number, string>;
  species: DexSpecies[];
  /** Species numbers in the Hisui Pokédex, and in Z-A's Lumiose and Hyperspace ones. */
  hisui: number[];
  za: number[];
  moves: Record<number, DexMove>;
  /** By version group, what each move's machine is called there, such as `TM24`. */
  machines: Record<number, Record<number, string>>;
  /** Move ids, shared between the forms and games that have the same list; level-up lists are flat `level, move` pairs, level 0 on evolving and -1 by reminder only. */
  learnsets: number[][];
}

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PATCHES_FILE, patchesSource } from '../scripts/patches';
import { ContentService, DEFAULT_ASSET_LIMITS, DEX_FILES, DEX_GAMES, type DexCsv, type HttpClient, POKEAPI_COMMIT, POKEDEX_REF, PokedexProvider, SPRITES_COMMIT, applyPatch, dexDetail, dexGameFor, dexList, fetchGuideWithImages, parseCsv, spriteUrl, toBase64 } from '../src';
import { DEX_PATCHES } from '../src/pokedex/patches';

const http: HttpClient = {
  async get(url) {
    expect(url).toContain(POKEAPI_COMMIT);
    return { status: 200, text: readFileSync(new URL(`pokedex-csv/${url.split('/').pop()}`, import.meta.url), 'utf8'), url };
  },
  async getBytes(url) {
    expect(url).toContain(SPRITES_COMMIT);
    return { status: 200, type: 'image/png', bytes: new TextEncoder().encode(url.split('/sprites/pokemon/')[1]!) };
  },
};
/** As the app has it once loaded: the saved sprites put on their species. */
async function download(client: HttpClient, onProgress?: (done: number, total: number) => void) {
  const { content } = await fetchGuideWithImages(new PokedexProvider(client), POKEDEX_REF, client, DEFAULT_ASSET_LIMITS, onProgress);
  if (content.kind !== 'pokedex') throw new Error(content.kind);
  for (const species of content.pack.species) species.sprite = `data:image/png;base64,${toBase64(content.assets![spriteUrl(species.id)]!.bytes)}`;
  return content.pack;
}
const pack = await download(http);

const find = (game: string, name: string, patches = DEX_PATCHES) => dexDetail(pack, game, dexList(pack, game).find((s) => s.name === name)!.id, patches);
/** How `name` is evolved into: the ordinary form's methods unless `form` names another. */
const into = (game: string, name: string, patches = DEX_PATCHES, form = '') => find(game, name, patches).chain.find((e) => e.to.name === name && e.form === form)?.methods;

const abilities = (game: string, name: string, patches = DEX_PATCHES) => find(game, name, patches).forms[0]!.abilities.map((a) => a.name);

describe('pokedex', () => {
  it('reads quoted CSV cells', () => {
    expect(parseCsv('id,name\n1,"a, ""b""\nc"\n2,\n')).toEqual([{ id: '1', name: 'a, "b"\nc' }, { id: '2', name: '' }]);
  });

  it.each([
    ['Pokemon Platinum Version', 'pt'],
    ['Pokémon Red Version', 'rb'],
    ['Pokemon - Emerald Version (USA, Europe)', 'e'],
    ['Pokémon Yellow Version: Special Pikachu Edition', 'y'],
    ['Pokémon HeartGold and SoulSilver', 'hgss'],
    ['Pokémon Fire Red Version', 'frlg'],
    ['Pokemon Black Version 2', 'b2w2'],
    ['Pokémon Black and White', 'bw'],
    ['Pokémon Ultra Sun', 'usum'],
    ["Pokémon: Let's Go, Eevee!", 'lgpe'],
    ['Pokémon Omega Ruby and Alpha Sapphire', 'oras'],
    ['Pokémon Legends: Z-A', 'za'],
    ['Pokémon X and Y', 'xy'],
    ['Pokémon Pinball: Ruby & Sapphire', undefined],
    ['Pokémon Mystery Dungeon: Red Rescue Team', undefined],
    ['Pokémon Radical Red', undefined],
    ['Metroid: Zero Mission', undefined],
  ])('reads %s as the game %s', (title, game) => expect(dexGameFor(title)).toBe(game));

  it('downloads as a guide that stays out of the library and the search sources', async () => {
    const service = new ContentService([new PokedexProvider(http)], undefined, { http });
    await service.enqueue(POKEDEX_REF);
    expect(service.downloads().failed).toEqual([]);
    expect((await service.getGuide(POKEDEX_REF)).kind).toBe('pokedex');
    expect(await service.library()).toEqual([]);
    expect(service.sources()).toEqual([]);
  });

  it('gives each species the sprite of the generation that introduced it', () => {
    const sprite = (game: string, name: string) => atob(dexList(pack, game).find((s) => s.name === name)!.sprite!.split(',')[1]!);
    expect(sprite('sv', 'Pikachu')).toBe('versions/generation-i/red-blue/transparent/25.png');
    expect(sprite('sv', 'Sylveon')).toBe('versions/generation-vi/x-y/700.png');
  });

  it('fails the whole download when a sprite cannot be fetched', async () => {
    const broken: HttpClient = { ...http, getBytes: async () => ({ status: 404, type: 'text/plain', bytes: new Uint8Array() }) };
    await expect(download(broken)).rejects.toThrow('images failed');
  });

  it.each([
    ['frlg', ['Trade to Ruby / Sapphire / Emerald and level up with 170+ beauty']],
    ['pt', ['Level up with 170+ beauty']],
    ['bw', ['Trade holding Prism Scale']],
    ['oras', ['Trade holding Prism Scale', 'Level up with 170+ beauty']],
    ['usum', ['Trade holding Prism Scale']],
    ['bdsp', ['Level up with 170+ beauty', 'Trade holding Prism Scale']],
    ['sv', ['Trade holding Prism Scale']],
  ])('evolves Milotic the %s way', (game, methods) => expect(into(game, 'Milotic')).toEqual(methods));

  it.each([
    ['pt', ['Level up at Eterna Forest'], ['Level up at Mt. Coronet']],
    ['b2w2', ['Level up at Pinwheel Forest'], ['Level up at Chargestone Cave']],
    ['oras', ['Level up at Petalburg Woods'], ['Level up at New Mauville']],
    ['usum', ['Level up at Lush Jungle'], ['Level up at Blush Mountain', 'Level up at Vast Poni Canyon']],
    ['swsh', ['Use Leaf Stone'], ['Use Thunder Stone']],
    ['la', ['Use Leaf Stone', 'Level up at the Moss Rock (Obsidian Fieldlands)'], ['Use Thunder Stone', 'Level up in the Coronet Highlands']],
    ['hgss', ['Trade to Diamond / Pearl / Platinum and level up at Eterna Forest'], ['Trade to Diamond / Pearl / Platinum and level up at Mt. Coronet']],
    ['bdsp', ['Use Leaf Stone', 'Level up at Eterna Forest'], ['Use Thunder Stone', 'Level up at Mt. Coronet']],
    ['sv', ['Use Leaf Stone'], ['Use Thunder Stone']],
  ])('evolves Leafeon and Magnezone the %s way', (game, leafeon, magnezone) => {
    expect(into(game, 'Leafeon')).toEqual(leafeon);
    expect(into(game, 'Magnezone')).toEqual(magnezone);
  });

  it.each([['xy', '2+ affection hearts'], ['usum', '2+ affection hearts'], ['swsh', '160+ friendship'], ['sv', '160+ friendship']])('evolves Sylveon the %s way', (game, needs) => {
    expect(into(game, 'Sylveon')).toEqual([`Level up knowing a Fairy move with ${needs}`]);
  });

  it.each([
    ['hgss', 'Glaceon', ['Trade to Diamond / Pearl / Platinum and level up at Route 217']],
    ['hgss', 'Probopass', ['Trade to Diamond / Pearl / Platinum and level up at Mt. Coronet']],
    ['swsh', 'Probopass', ['Use Thunder Stone']],
    ['bdsp', 'Probopass', ['Level up at Mt. Coronet']],
    ['la', 'Glaceon', ['Use Ice Stone', 'Level up at the Ice Rock (Alabaster Icelands)']],
    ['la', 'Probopass', ['Use Thunder Stone', 'Level up in the Coronet Highlands']],
    ['sv', 'Probopass', ['Use Thunder Stone']],
    ['bdsp', 'Glaceon', ['Level up at Route 217', 'Use Ice Stone (not legitimately obtainable)']],
    ['swsh', 'Crabominable', ['Not obtainable in Sword / Shield']],
    ['sv', 'Crabominable', ['Use Ice Stone']],
  ])('evolves in %s: %s', (game, name, methods) => expect(into(game, name)).toEqual(methods));

  it('has patches in sync with patches.yaml (run `npm run dex-patches` after changing it)', () => {
    expect(readFileSync(PATCHES_FILE, 'utf8')).toBe(patchesSource());
  });

  it('has no stale patch', () => {
    // The excerpt stands in for upstream, so a bump has to cut it again.
    expect(readFileSync(new URL('pokedex-csv/LICENSE.md', import.meta.url), 'utf8')).toContain(POKEAPI_COMMIT);
    for (const game of DEX_GAMES) {
      const methods = new Map<string, string[]>();
      for (const patch of DEX_PATCHES.filter((p) => p.games.includes(game.id))) {
        const key = `${patch.species} ${patch.form ?? ''}`;
        const before = methods.get(key) ?? into(game.id, patch.species, [], patch.form) ?? [];
        if (patch.remove) expect(before, patch.id).toContain(patch.remove);
        if (patch.add) expect(before, patch.id).not.toContain(patch.add);
        if (patch.removeAbility) expect(abilities(game.id, patch.species, []), patch.id).toContain(patch.removeAbility);
        if (patch.note) expect(find(game.id, patch.species, []).forms.map((f) => f.label), patch.id).toContain(patch.form ?? '');
        methods.set(key, applyPatch(before, patch));
      }
    }
  });

  it('keeps side-series methods to their own games', () => {
    expect(into('la', 'Alakazam')).toEqual(['Trade', 'Use Linking Cord']);
    expect(into('sv', 'Alakazam')).toEqual(['Trade']);
    expect(into('la', 'Chansey')).toEqual(['Use Oval Stone during the day']);
    expect(into('sv', 'Kleavor')).toEqual(['Use Black Augurite (Legends: Arceus)']);
    expect(dexList(pack, 'swsh').map((s) => s.name)).not.toContain('Kleavor');
  });

  it('has only what a generation had', () => {
    expect(dexList(pack, 'rb').map((s) => s.name)).not.toContain('Umbreon');
    expect(dexList(pack, 'rb').map((s) => s.name)).not.toContain('Magnezone');
    expect(find('rb', 'Magneton').chain.map((e) => e.to.name)).toEqual(['Magneton']);
  });

  it('shows stats, types and abilities as of the game', () => {
    const butterfree = find('rb', 'Butterfree').forms[0]!;
    expect(butterfree.stats.map((s) => s.label)).toEqual(['HP', 'Attack', 'Defense', 'Special', 'Speed']);
    expect(butterfree.stats[3]!.value).toBe(80);
    expect(butterfree.abilities).toEqual([]);
    expect(find('pt', 'Butterfree').forms[0]!.stats[3]).toEqual({ label: 'Sp. Atk', value: 80 });
    expect(find('xy', 'Butterfree').forms[0]!.stats[3]!.value).toBe(90);
    expect(find('pt', 'Butterfree').forms[0]!.abilities).toEqual([{ name: 'Compound Eyes', hidden: false }]);
    expect(find('rb', 'Magnemite').forms[0]!.types).toEqual(['Electric']);
    expect(find('b2w2', 'Clefairy').forms[0]!.types).toEqual(['Normal']);
    expect(find('xy', 'Clefairy').forms[0]!.types).toEqual(['Fairy']);
  });

  it.each(['Koffing', 'Weezing'])('gives %s Stench only from Gen 8', (name) => {
    expect(abilities('usum', name)).toEqual(['Levitate']);
    expect(abilities('swsh', name)).toEqual(['Levitate', 'Neutralizing Gas', 'Stench']);
  });

  it.each([
    ['Charizard', 'bw', []],
    ['Charizard', 'xy', ['Mega Charizard X', 'Mega Charizard Y']],
    ['Charizard', 'lgpe', ['Mega Charizard X', 'Mega Charizard Y']],
    ['Charizard', 'swsh', []],
    ['Charizard', 'za', ['Mega Charizard X', 'Mega Charizard Y']],
    ['Deoxys', 'rs', []],
    ['Deoxys', 'e', ['Speed Forme']],
    ['Deoxys', 'frlg', ['Attack Forme', 'Defense Forme']],
    ['Deoxys', 'pt', ['Attack Forme', 'Defense Forme', 'Speed Forme']],
    ['Rotom', 'dp', []],
    ['Rotom', 'pt', ['Heat Rotom', 'Wash Rotom', 'Frost Rotom', 'Fan Rotom', 'Mow Rotom']],
    ['Vulpix', 'bdsp', []],
    ['Vulpix', 'la', ['Alolan Form']],
    ['Raichu', 'la', []],
    ['Shellos', 'pt', []],
  ])('offers %s in %s the forms %j', (name, game, forms) => {
    expect(find(game, name).forms.slice(1).map((f) => f.label)).toEqual(forms);
  });

  it('has only the Hisui Pokédex in Legends: Arceus', () => {
    const names = dexList(pack, 'la').map((s) => s.name);
    expect(names).toContain('Kleavor');
    expect(names).not.toContain('Crabominable');
    expect(names).not.toContain('Meowth');
  });

  it('types Arceus by form', () => {
    const forms = find('pt', 'Arceus').forms;
    expect(forms).toHaveLength(17);
    expect(forms.find((f) => f.label === 'Fire Type')!.types).toEqual(['Fire']);
  });

  it.each([['Espeon', 'during the day'], ['Umbreon', 'at night']])('needs a trade for %s in FireRed', (name, time) => {
    expect(into('frlg', name)).toEqual([`Trade to Ruby / Sapphire / Emerald and level up with 220+ friendship ${time}`]);
    expect(into('e', name)).toEqual([`Level up with 220+ friendship ${time}`]);
  });

  it.each([
    ['Raticate', 'Level 20'],
    ['Persian', 'Level 28'],
    ['Raichu', "Doesn't evolve in Let's Go. In-game trade at Saffron City"],
    ['Marowak', "Doesn't evolve in Let's Go. In-game trade at Fuchsia City"],
  ])('evolves Alolan %s the Let\'s Go way', (name, method) => expect(into('lgpe', name, DEX_PATCHES, 'Alolan Form')).toEqual([method]));

  it.each([['sv', ['', 'Battle Bond Greninja']], ['za', ['', 'Mega Greninja']]])('lists ability-only forms in %s only if it has abilities', (game, forms) => {
    expect(find(game, 'Greninja').forms.map((f) => f.label)).toEqual(forms);
  });

  it('keeps a form that only differs by ability when it has its own evolution', () => {
    expect(find('la', 'Basculin').forms.map((f) => f.label)).toEqual(['', 'White-Striped Form']);
  });

  it('has only the Lumiose and Hyperspace Pokédexes in Legends: Z-A', () => {
    const names = dexList(pack, 'za').map((s) => s.name);
    expect(names).toEqual(expect.arrayContaining(['Greninja', 'Meowth']));
    expect(names).not.toContain('Basculin');
    expect(names).not.toContain('Clodsire');
  });

  it.each([
    ['bdsp', ['']],
    ['usum', ['', 'Alolan Form']],
  ])('evolves regional forms in %s only where the game has them', (game, forms) => {
    expect(find(game, 'Persian').chain.map((e) => e.form)).toEqual(forms);
  });

  it('notes forms a game has but never gave out', () => {
    const eternal = (game: string) => find(game, 'Floette').forms.find((f) => f.label === 'Eternal Flower');
    expect(eternal('xy')!.note).toBe('Never released for this game.');
    expect(eternal('za')!.note).toBeUndefined();
    expect(eternal('sv')).toBeUndefined();
    expect(find('swsh', 'Eternatus').forms.map((f) => !!f.note)).toEqual([false, true]);
  });

  it('lists regional forms from their generation on', () => {
    expect(find('oras', 'Persian').forms.map((f) => f.label)).toEqual(['']);
    const sm = find('sm', 'Persian');
    expect(sm.forms.map((f) => [f.label, f.types])).toEqual([['', ['Normal']], ['Alolan Form', ['Dark']]]);
    expect(sm.chain.map((e) => [e.form, ...e.methods])).toEqual([['', 'Level 28'], ['Alolan Form', 'Level up with 220+ friendship']]);
  });
});

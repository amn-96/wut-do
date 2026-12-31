import { DEX_FILES, type DexCsv, POKEAPI_COMMIT, buildPokedex, spriteUrl } from '../../pokedex/build';
import { type FetchGuideOptions, type Game, type GuideContent, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { fetchText } from '../shared';

/** The offline Pokédex is the one "guide" of this provider; it has its own screen and never enters the library. */
export const POKEDEX_REF: GuideRef = { provider: 'pokedex', id: 'national', gameId: 'national', title: 'Offline Pokédex', format: 'pokedex', url: 'https://github.com/PokeAPI/pokeapi' };

export class PokedexProvider implements GuideProvider {
  readonly id = 'pokedex' as const;
  readonly name = 'Pokédex';
  readonly allImages = true;
  constructor(private http: HttpClient) {}

  async searchGames(): Promise<Game[]> { return [{ provider: this.id, id: POKEDEX_REF.gameId, title: POKEDEX_REF.title, url: POKEDEX_REF.url }]; }
  async listGuides(): Promise<GuideRef[]> { return [POKEDEX_REF]; }

  async fetchGuide(_ref: GuideRef, opts: FetchGuideOptions = {}): Promise<GuideContent> {
    const csv = {} as DexCsv;
    for (const [i, file] of DEX_FILES.entries()) {
      opts.signal?.throwIfAborted();
      opts.onProgress?.(i, DEX_FILES.length);
      const url = `https://raw.githubusercontent.com/PokeAPI/pokeapi/${POKEAPI_COMMIT}/data/v2/csv/${file}.csv`;
      csv[file] = await fetchText(this.http, this.id, url);
    }
    const pack = buildPokedex(csv);
    return { kind: 'pokedex', pack, sprites: pack.species.map((species) => spriteUrl(species.id)) };
  }
}

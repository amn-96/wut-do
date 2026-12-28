// Shared with scripts/boxart-index.ts, which plain node runs: keep this file free of imports.

/** libretro-thumbnails repository by RomM platform slug. */
export const LIBRETRO_REPOS: Record<string, string> = {
  nes: 'Nintendo_-_Nintendo_Entertainment_System',
  snes: 'Nintendo_-_Super_Nintendo_Entertainment_System',
  n64: 'Nintendo_-_Nintendo_64',
  ngc: 'Nintendo_-_GameCube',
  wii: 'Nintendo_-_Wii',
  wiiu: 'Nintendo_-_Wii_U',
  gb: 'Nintendo_-_Game_Boy',
  gbc: 'Nintendo_-_Game_Boy_Color',
  gba: 'Nintendo_-_Game_Boy_Advance',
  nds: 'Nintendo_-_Nintendo_DS',
  '3ds': 'Nintendo_-_Nintendo_3DS',
  sms: 'Sega_-_Master_System_-_Mark_III',
  genesis: 'Sega_-_Mega_Drive_-_Genesis',
  segacd: 'Sega_-_Mega-CD_-_Sega_CD',
  gamegear: 'Sega_-_Game_Gear',
  saturn: 'Sega_-_Saturn',
  dc: 'Sega_-_Dreamcast',
  psx: 'Sony_-_PlayStation',
  ps2: 'Sony_-_PlayStation_2',
  ps3: 'Sony_-_PlayStation_3',
  psp: 'Sony_-_PlayStation_Portable',
  psvita: 'Sony_-_PlayStation_Vita',
  xbox: 'Microsoft_-_Xbox',
  xbox360: 'Microsoft_-_Xbox_360',
  tg16: 'NEC_-_PC_Engine_-_TurboGrafx_16',
  ngp: 'SNK_-_Neo_Geo_Pocket',
  arcade: 'MAME',
};

/** An index entry: a boxart file name without `.png`, or `[title, file]` where the title only exists as a link to another file. */
export type BoxArtEntry = string | [title: string, file: string];

const ROMAN: Record<string, string> = { ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9', x: '10', xi: '11', xii: '12' };

/** The comparable form of a game title or a file name. File names have `_` for `&` (spaced) and for `:` and `/` (not). */
export const plainTitle = (name: string): string =>
  name.replace(/\s*[([].*?[)\]]/g, '').replace(/^(.*?), (The|A|An)\b/, '$2 $1').normalize('NFD').replace(/[\u0300-\u036f']/g, '').toLowerCase()
    .replace(/&| _ /g, ' and ').split(/[^a-z0-9]+/).filter((word) => word && !['the', 'a', 'an'].includes(word)).map((word) => ROMAN[word] ?? word).join(' ');

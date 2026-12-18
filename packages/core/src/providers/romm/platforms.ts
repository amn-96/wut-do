/** Site platform labels (GameFAQs short codes, Neoseeker and Zelda Dungeon names) by the RomM platform slug they mean. Add a row when a label misses. */
const LABELS: Record<string, string[]> = {
  nes: ['NES', 'Nintendo Entertainment System', 'Famicom'],
  snes: ['SNES', 'Super Nintendo', 'Super NES', 'Super Famicom'],
  n64: ['N64', 'Nintendo 64'],
  ngc: ['GameCube', 'GC', 'NGC'],
  wii: ['Wii'],
  wiiu: ['Wii U'],
  switch: ['Switch', 'Nintendo Switch'],
  gb: ['GB', 'Game Boy'],
  gbc: ['GBC', 'Game Boy Color'],
  gba: ['GBA', 'Game Boy Advance'],
  nds: ['DS', 'NDS', 'Nintendo DS'],
  '3ds': ['3DS', 'Nintendo 3DS'],
  sms: ['SMS', 'Master System', 'Sega Master System'],
  genesis: ['Genesis', 'Mega Drive', 'Sega Genesis'],
  segacd: ['Sega CD', 'Mega CD'],
  gamegear: ['Game Gear', 'GG'],
  saturn: ['Saturn', 'Sega Saturn'],
  dc: ['Dreamcast', 'DC'],
  psx: ['PS', 'PSX', 'PS1', 'PlayStation'],
  ps2: ['PS2', 'PlayStation 2'],
  ps3: ['PS3', 'PlayStation 3'],
  psp: ['PSP', 'PlayStation Portable'],
  psvita: ['Vita', 'PS Vita', 'PlayStation Vita'],
  xbox: ['Xbox'],
  xbox360: ['Xbox 360', '360'],
  tg16: ['TurboGrafx-16', 'TG16', 'PC Engine'],
  ngp: ['Neo Geo Pocket', 'NGP'],
  neogeoaes: ['Neo Geo', 'Neo Geo AES'],
  arcade: ['Arcade'],
  win: ['PC', 'Windows'],
};

const key = (label: string) => label.toLowerCase().replace(/[^a-z0-9]/g, '');

const SLUG_BY_LABEL = new Map(Object.entries(LABELS).flatMap(([slug, labels]) => labels.map((label) => [key(label), slug] as const)));

/** Slugs for a game's platform text ("Switch, Wii U" lists several); empty when no label is known. */
export const rommSlugs = (platform: string | undefined): string[] =>
  (platform ?? '').split(',').flatMap((label) => SLUG_BY_LABEL.get(key(label)) ?? []);

/** Writes packages/web/src/pokedex.bin, the Pokédex the apps ship: core's DexPack with its sprites, as gzipped JSON. Run: npm run pokedex */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { DEX_FILES, type DexCsv, POKEAPI_COMMIT, buildPokedex, spriteUrl } from '../packages/core/src/pokedex/build.ts';

const SPRITE_WORKERS = 8;

export async function buildPack(download: (url: string) => Promise<Buffer>) {
  const csv = {} as DexCsv;
  for (const file of DEX_FILES) csv[file] = (await download(`https://raw.githubusercontent.com/PokeAPI/pokeapi/${POKEAPI_COMMIT}/data/v2/csv/${file}.csv`)).toString();
  const pack = buildPokedex(csv);
  const waiting = [...pack.species];
  await Promise.all(Array.from({ length: SPRITE_WORKERS }, async () => {
    for (let species = waiting.pop(); species; species = waiting.pop()) species.sprite = `data:image/png;base64,${(await download(spriteUrl(species.id))).toString('base64')}`;
  }));
  return pack;
}

async function fetchBytes(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(import.meta.dirname, '..');
  // Named after the builder's sources, so a change to them rebuilds it and nothing else fetches it again.
  const hash = createHash('sha256');
  for (const source of ['scripts/build-pokedex.ts', 'packages/core/src/pokedex/build.ts']) hash.update(readFileSync(join(root, source)));
  const cacheDir = process.env.DEX_CACHE_DIR || join(root, 'node_modules/.cache/wutdo');
  const cached = join(cacheDir, `pokedex-${hash.digest('hex').slice(0, 12)}.bin`);
  if (!existsSync(cached)) {
    mkdirSync(cacheDir, { recursive: true });
    writeFileSync(cached, gzipSync(JSON.stringify(await buildPack(fetchBytes)), { level: 9 }));
  }
  // The Docker stage that only builds the pack has none of the web package.
  mkdirSync(join(root, 'packages/web/src'), { recursive: true });
  copyFileSync(cached, join(root, 'packages/web/src/pokedex.bin'));
}

/** Writes public/pokedex.bin, the Pokédex archive the APK ships. Kept per DEX_VERSION, so it is fetched once. */
import { DEFAULT_ASSET_LIMITS, DEX_VERSION, FetchHttpClient, POKEDEX_REF, createProviders, fetchGuideWithImages, packArchive } from '@wutdo/core';
import { copyFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const cacheDir = process.env.DEX_CACHE_DIR || 'node_modules/.cache/wutdo';
const cached = join(cacheDir, `pokedex-${DEX_VERSION.replaceAll(':', '-')}.bin`);
if (!existsSync(cached)) {
  const http = new FetchHttpClient();
  const provider = createProviders(http).find((p) => p.id === POKEDEX_REF.provider)!;
  const { content } = await fetchGuideWithImages(provider, POKEDEX_REF, http, DEFAULT_ASSET_LIMITS);
  mkdirSync(cacheDir, { recursive: true });
  writeFileSync(cached, await packArchive(POKEDEX_REF, content));
}
mkdirSync('public', { recursive: true });
copyFileSync(cached, 'public/pokedex.bin');

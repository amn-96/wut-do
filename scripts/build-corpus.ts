// Builds packages/core/test/fixtures/corpus/*.txt (what each provider extracts as `fetchGuide(...).text`) from captured pages. Run: npx tsx scripts/build-corpus.ts
import { readFileSync, writeFileSync } from 'node:fs';
import { GameFaqsProvider, NeoseekerProvider, type GuideRef } from '../packages/core/src';

const F = new URL('../packages/core/test/fixtures/', import.meta.url);
const parasiteEve = ['28658-walkthrough', '31680-e', '39901-f', '41089-g', '41679-story', '54125-debug', '78288-l38', '186724-h', '267901-chrysler-a', '1599619-text'];
const guides: Array<[stem: string, site: 'gamefaqs' | 'neoseeker', source: string]> = [
  ['gf-ct-55027', 'gamefaqs', 'gamefaqs/guide.html'],
  ['gf-ct-17035', 'gamefaqs', 'corpus/src/gf-ct-17035.html'],
  ['neo-ct-26242', 'neoseeker', 'neoseeker/guide-large.html'],
  ['neo-ct-enemyai', 'neoseeker', 'neoseeker/guide.html'],
  ['neo-dos-julius', 'neoseeker', 'corpus/src/neo-dos-julius.html'],
  ...parasiteEve.map((id): [string, 'neoseeker', string] => [`pe-${id === '186724-h' ? '186724' : id}`, 'neoseeker', `corpus/src/pe-${id}.html`]),
];

for (const [stem, site, source] of guides) {
  const text = readFileSync(new URL(source, F), 'utf8');
  const http = { get: async (url: string) => ({ status: 200, text, url }) };
  const provider = site === 'gamefaqs' ? new GameFaqsProvider(http) : new NeoseekerProvider(http);
  const ref: GuideRef = { provider: site, id: stem, gameId: stem, title: stem, format: 'txt', url: `https://example.test/${stem}` };
  const guide = await provider.fetchGuide(ref);
  if (guide.kind !== 'txt') throw new Error(`${stem}: expected txt, got ${guide.kind}`);
  writeFileSync(new URL(`corpus/${stem}.txt`, F), guide.text);
}

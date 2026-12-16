// Builds saved-guide bodies from the gitignored Zelda Dungeon / corpus fixtures for the desktop progressive-loading benchmark.
//   npx tsx tools/perf/seed-guides.ts <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { type GuideContent, type HttpClient, ZeldaDungeonProvider } from '../../packages/core/src';

const fx = (dir: string, name: string) => readFileSync(new URL(`../../packages/core/test/fixtures/${dir}/${name}`, import.meta.url), 'utf8');
const B = 'https://www.zeldadungeon.net';

/** A walkthrough whose every chapter URL is answered with one real chapter page, as the provider tests do. */
async function walkthrough(id: string, rootFile: string, chapterFile: string): Promise<GuideContent> {
  const root = fx('zeldadungeon', rootFile);
  const chapter = fx('zeldadungeon', chapterFile);
  const pages = new Map<string, string>([[`${B}/${id}/`, root]]);
  for (const m of root.matchAll(new RegExp(`href="((?:${B})?/(?:${id}/[^"/]+/|wiki/Walkthrough:[^"#]+))"`, 'g'))) pages.set(new URL(m[1]!, B).href, chapter);
  const http: HttpClient = { async get(url) { const text = pages.get(url); if (text === undefined) throw new Error(url); return { status: 200, text, url }; } };
  const provider = new ZeldaDungeonProvider(http, { pageDelayMs: 0 });
  const game = { provider: 'zeldadungeon' as const, id, title: id, url: `${B}/${id}/` };
  const [ref] = await provider.listGuides(game);
  return provider.fetchGuide(ref!);
}

const large = await walkthrough('ocarina-of-time-walkthrough', 'oot-root.html', 'alttp-eastern.html');
const lastPage = large.kind === 'pages' ? large.pages.at(-1)! : undefined;
if (large.kind === 'pages' && lastPage) {
  large.pages[9]!.html += `<p><a id="test-link-page" href="${lastPage.url}">to the last page</a> <a id="test-link-anchor" href="#test-anchor">to the anchor</a></p>`;
  lastPage.html += '<p id="test-anchor">unique anchor target</p><p><span id="test-colored" style="color:#000080">navy text</span></p>';
}
const medium = await walkthrough('a-link-to-the-past-walkthrough', 'alttp-root.html', 'totk-fire-temple.html').then((c) => (c.kind === 'pages' ? { ...c, pages: c.pages.slice(0, 6) } : c));
const text: GuideContent = { kind: 'txt', text: fx('corpus', 'gf-ct-17035.txt') } as GuideContent;
const stats = (c: GuideContent) => c.kind === 'pages' ? { pages: c.pages.length, bytes: c.pages.reduce((n, p) => n + p.html.length, 0), imgs: c.pages.reduce((n, p) => n + (p.html.match(/<img\b/g)?.length ?? 0), 0) } : {};
console.error('large', stats(large), 'medium', stats(medium));
writeFileSync(process.argv[2]!, JSON.stringify({ large, medium, text }));

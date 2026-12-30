import { existsSync, readFileSync } from 'node:fs';
import { BulbapediaProvider } from '@wutdo/core';
import { type Browser, chromium } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { frameCss } from '../../web/src/frameCss';

const CHROMIUM = process.env.CHROMIUM_PATH ?? chromium.executablePath();
const fixture = (name: string) => new URL(`../../core/test/fixtures/bulbapedia/${name}.json`, import.meta.url);
const CHAPTERS = ['plat-part3', 'hgss-part3', 'rb-part1'];

/** Screen sizes in CSS px, docs/DESIGN.md section 8. */
const SCREENS = { square: [720, 720], '4:3': [640, 480], '16:9': [832, 468], vertical: [412, 915] } as const;
/** The reader's default side margins, and its default and a large font size. */
const MARGIN = 8, FONTS = [17, 24];

/** The frame document `HtmlFrame` builds, for one downloaded chapter. */
async function frameDocument(chapter: string, font: number) {
  const provider = new BulbapediaProvider({ get: async (url) => ({ status: 200, text: readFileSync(fixture(chapter), 'utf8'), url }) });
  const page = await provider.fetchPage({} as never, { title: 'Part', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:X/Part_1' });
  const css = provider.view({ kind: 'html', html: '', baseUrl: '' }).css;
  return `<!doctype html><meta charset="utf-8"><style>:root { --hairline: #888; }</style><style>${frameCss(font)}</style><style>${css}</style>${page.html}`;
}

/** Runs in the page: what is wrong with its layout, as readable lines. */
function faults({ compact, scale }: { compact: boolean; scale: number }) {
  const found: string[] = [];
  const root = document.documentElement;
  const name = (el: Element) => `${el.tagName.toLowerCase()} "${el.textContent!.replace(/\s+/g, ' ').trim().slice(0, 40)}"`;
  const width = (el: Element) => el.getBoundingClientRect().width;
  if (root.scrollWidth > root.clientWidth) found.push(`page is ${root.scrollWidth - root.clientWidth}px too wide`);
  for (const el of document.querySelectorAll('table, td, th, img')) {
    if (el.getBoundingClientRect().right > root.clientWidth + 1) found.push(`${name(el)} runs off the screen`);
    else if (el.tagName === 'TABLE' && el.scrollWidth > el.clientWidth + 2) found.push(`${name(el)} has hidden columns`);
  }
  for (const table of document.querySelectorAll('table.roundy, table.expandable')) {
    if (width(table) < width(table.parentElement!) * 0.9 && !table.parentElement!.closest('table')) found.push(`${name(table)} is squeezed to ${Math.round(width(table))}px`);
  }
  for (const figure of document.querySelectorAll('figure')) {
    if (figure.closest('table')) continue;
    const { paddingLeft, paddingRight } = getComputedStyle(figure.parentElement!);
    const share = width(figure) / (width(figure.parentElement!) - parseFloat(paddingLeft) - parseFloat(paddingRight));
    const picture = width(figure.querySelector('img')!) / width(figure);
    if (compact && (share < 0.99 || picture < 0.95)) found.push(`${name(figure)} is not full width`);
    if (!compact && share > 0.46) found.push(`${name(figure)} takes more than its float`);
  }
  for (const icon of document.querySelectorAll('td[rowspan="2"] img[width="32"]')) if (width(icon) < 64) found.push(`party icon ${icon.getAttribute('alt')} is ${width(icon)}px`);
  for (const sprite of document.querySelectorAll('td[colspan="3"] img[width="80"]')) {
    // The row is as tall as its party, or as its trainer when the party is one Pokémon.
    const row = sprite.closest('table')!.closest('tr')!;
    const party = Number(row.querySelector(':scope > td')!.getAttribute('rowspan') ?? 1);
    const height = row.querySelector(':scope > td')!.getBoundingClientRect().height;
    if (height > Math.max(party * 100, compact ? 200 : 110) * scale) found.push(`trainer ${sprite.getAttribute('alt')} is ${Math.round(height)}px tall for ${party} Pokémon`);
  }
  return found;
}

describe.skipIf(!existsSync(CHROMIUM) || !CHAPTERS.every((chapter) => existsSync(fixture(chapter))))('Bulbapedia layout in a real browser', () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch({ executablePath: CHROMIUM }); });
  afterAll(() => browser.close());

  it.each(Object.entries(SCREENS).flatMap(([name, size]) => FONTS.map((font) => [name, font, size] as const)))('fits a %s screen at %ipx', async (_, font, [screenWidth, height]) => {
    const page = await browser.newPage({ viewport: { width: screenWidth - 2 * MARGIN, height } });
    for (const chapter of CHAPTERS) {
      const html = await frameDocument(chapter, font);
      // Sprites are stood in for at their declared size: nothing is fetched.
      const sizes = new Map([...html.matchAll(/src="([^"]+)"[^>]*? width="(\d+)" height="(\d+)"/g)].map(([, src, w, h]) => [src!, [w, h]]));
      await page.unrouteAll();
      await page.route('**/*', (route) => {
        const [w, h] = sizes.get(route.request().url()) ?? [1, 1];
        return route.fulfill({ contentType: 'image/svg+xml', body: `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"/>` });
      });
      await page.setContent(html);
      expect(await page.evaluate(faults, { compact: screenWidth < 600, scale: font / 17 }), chapter).toEqual([]);
    }
    await page.close();
  }, 60_000);
});

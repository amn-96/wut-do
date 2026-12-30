import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BulbapediaProvider, type HttpClient, htmlToText, imageUrls, parseHtml } from '../src';
import { parseContents } from '../src/providers/bulbapedia';

const fx = (n: string) => readFileSync(new URL(`./fixtures/bulbapedia/${n}`, import.meta.url), 'utf8');
/** API answers by the wiki page asked for, or the game list's two batches. Pages without an answer are blocked. */
const answers: Record<string, string> = {};
const asked: string[] = [];
const stub: HttpClient = {
  async get(url) {
    const query = new URL(url).searchParams;
    const key = query.get('page') ?? (query.has('apcontinue') ? 'games-2.json' : 'games.json');
    asked.push(key);
    const text = query.has('list') ? fx(key) : answers[key];
    return { status: text === undefined ? 403 : 200, text: text ?? '', url };
  },
};

// Fixtures are real third-party pages and are gitignored: tests skip when absent.
const HAVE = existsSync(new URL('./fixtures/bulbapedia/games.json', import.meta.url));
const provider = () => new BulbapediaProvider(stub, { pageDelayMs: 0 });
const game = async (query: string) => (await provider().searchGames(query))[0]!;
const download = async (query: string) => provider().fetchGuide((await provider().listGuides(await game(query)))[0]!);

describe.skipIf(!HAVE)('BulbapediaProvider (real fixtures)', () => {
  it('finds games across result batches, without accents or a single version name', async () => {
    asked.length = 0;
    const found = await provider().searchGames('Pokemon Red Version');
    expect(asked).toEqual(['games.json', 'games-2.json']);
    expect(found[0]).toMatchObject({ title: 'Pokémon Red and Blue', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Red_and_Blue' });
    expect(found.every((g) => !g.title.includes('/'))).toBe(true);
  });

  it('downloads a game as its intro and chapters in contents order, grouped', async () => {
    answers['Walkthrough:Pokémon_Red_and_Blue'] = fx('rb-root.json');
    answers['Walkthrough:Pokémon_Red_and_Blue/Part_1'] = fx('rb-part1.json');
    const guide = await download('red and blue');
    if (guide.kind !== 'pages') throw new Error('expected pages');
    expect(guide.pages).toHaveLength(18);
    expect(guide.pages.map((p) => p.title).slice(0, 2)).toEqual(['Introduction', 'Part 1: Introduction, Pallet Town']);
    expect(guide.pages.map((p) => p.group)).toEqual([undefined, ...Array(16).fill('Main Storyline'), 'Post-Game']);
    // the "guide for FireRed is here" link is not a chapter
    expect(guide.pages.every((p) => !p.url.includes('FireRed'))).toBe(true);
    expect(guide.pages[0]!.html).not.toContain('Part_2');
    // a blocked chapter is a placeholder, not a failed download
    expect(guide.pages[2]).toMatchObject({ missing: true });

    const part = guide.pages[1]!.html;
    expect(part).toContain('class="partybox');
    expect(part).not.toMatch(/<style|<script|PKMNnone|Project Walkthroughs|WTName|style="[^"]*background|data-file/);
    const urls = imageUrls({ kind: 'pages', pages: [guide.pages[1]!] });
    expect(urls.length).toBeGreaterThan(20);
    expect(urls.every((u) => u.startsWith('https://archives.bulbagarden.net/media/'))).toBe(true);
  });

  it('drops spacer rows and empty move slots, keeping every row with content', async () => {
    answers['Walkthrough:Pokémon_Platinum/Part_3'] = fx('plat-part3.json');
    const page = await provider().fetchPage({} as never, { title: 'Part 3', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Platinum/Part_3' });
    const doc = await parseHtml(`<body>${page.html}</body>`);
    const blank = (n: Element) => !n.textContent!.trim() && !n.querySelector('img');
    expect(Array.from(doc.querySelectorAll('tr, .PKMNmovebox')).filter(blank)).toHaveLength(0);
    expect(doc.querySelectorAll('.PKMNmovebox').length).toBeGreaterThan(10);
    expect(page.html).toContain('Big Pearl');
    expect(page.html).toContain('Youngster Jonathon');
  });

  it('reads a real chapter\'s tables row by row, keeping only the versions a row is true for', async () => {
    const chapter = async (fixture: string) => {
      answers['Walkthrough:X/Part_1'] = fx(fixture);
      return provider().fetchPage({} as never, { title: 'Part', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:X/Part_1' });
    };
    const plat = await chapter('plat-part3.json');
    const text = htmlToText(plat.html);
    expect(text).toContain('Pokémon: Zubat; Games: Pt; Location: Grass; Levels: 3; Rate Morning: 0%; Rate Day: 0%; Rate Night: 10%');
    expect(text).toContain('Item: Memo Pad; Location: Obtained from the Pokétch Company president after obtaining the Coal Badge; Games: Pt');
    expect(text).toContain('Trainer: Youngster Darius, Reward: $144; Pokémon: Onix♂ Lv.9, No item');
    expect(text).toMatch(/Types: Rock, Ground, Ability: Rock Head, Held item: None\n+Rock Throw, Rock, Physical/);
    expect(htmlToText((await chapter('hgss-part3.json')).html)).toContain('Pokémon: Weedle; Games: SS;');
    const rb = await chapter('rb-part1.json');
    expect(htmlToText(rb.html)).toContain('Pokémon: Bulbasaur; Games: R B;');
    expect(rb.html).not.toContain('A colored background');
  });

  it('keeps trainer tables of a later game, and DLC chapters under their own name', async () => {
    answers['Walkthrough:Pokémon_Sword_and_Shield'] = fx('swsh-root.json');
    answers['Walkthrough:Pokémon_Sword_and_Shield/Part_1'] = fx('hgss-part3.json');
    const guide = await download('sword and shield');
    if (guide.kind !== 'pages') throw new Error('expected pages');
    const urls = guide.pages.map((p) => p.url);
    expect(urls.some((u) => u.endsWith('/Walkthrough:The_Isle_of_Armor/Part_1'))).toBe(true);
    expect(urls.some((u) => u.endsWith('/Walkthrough:The_Crown_Tundra/Part_1'))).toBe(true);
    expect(guide.pages[1]!.html).toMatch(/<table class="roundy"[\s\S]*Bug Catcher/);
  });

  it('a game without chapters is one page, and its art is the infobox box art', async () => {
    answers['Walkthrough:Detective_Pikachu'] = fx('detective-pikachu.json');
    answers['Walkthrough:Pokémon_Red_and_Blue'] = fx('rb-root.json');
    expect((await download('detective pikachu')).kind).toBe('html');
    const [ref] = await provider().listGuides(await game('red and blue'));
    expect(await provider().fetchArtUrl(ref!)).toContain('Red_EN_boxart.png');
  });
});

it('keeps version marks apart from the word they follow in a chapter title', async () => {
  const doc = await parseHtml('<table><tbody><tr><th><a href="/wiki/Walkthrough:X/Part_1">Part 1</a></th><td><i>Naranja Academy<sup>S</sup>/Uva Academy<sup>V</sup></i></td></tr></tbody></table>');
  expect(parseContents(doc)[0]!.title).toBe('Part 1: Naranja Academy S/Uva Academy V');
});

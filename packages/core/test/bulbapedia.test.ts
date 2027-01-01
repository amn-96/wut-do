import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BulbapediaProvider, type HttpClient, bulbapediaSpecies, htmlToText, imageUrls, parseHtml } from '../src';
import { parseContents } from '../src/providers/bulbapedia';
import { PAPER_INK, TYPE_COLOURS } from '../src/providers/bulbapedia/style';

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
    expect(part).toContain('class="bp-list bp-boss');
    expect(part).not.toMatch(/<style|<script|PKMNnone|Project Walkthroughs|WTName|style="[^"]*background|data-file/);
    const urls = imageUrls({ kind: 'pages', pages: [guide.pages[1]!] });
    expect(urls.length).toBeGreaterThan(20);
    expect(urls.every((u) => u.startsWith('https://archives.bulbagarden.net/media/'))).toBe(true);
  });

  it('rebuilds tables and party cards, dropping spacer rows and empty move slots', async () => {
    answers['Walkthrough:Pokémon_Platinum/Part_3'] = fx('plat-part3.json');
    const page = await provider().fetchPage({ gameId: 'Pokémon Platinum' } as never, { title: 'Part 3', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:Pok%C3%A9mon_Platinum/Part_3' });
    const doc = await parseHtml(`<body>${page.html}</body>`);
    const blank = (n: Element) => !n.textContent!.trim() && !n.querySelector('img');
    expect(Array.from(doc.querySelectorAll('tr, .bp-move')).filter(blank)).toHaveLength(0);
    // Nothing of the wiki's own trainer, item, encounter or card markup is left.
    expect(Array.from(doc.querySelectorAll('.roundy, .expandable, .PKMNbox'), (el) => el.getAttribute('class'))).toEqual([]);
    expect(doc.querySelectorAll('.bp-move[data-type]').length).toBeGreaterThan(10);
    // Names stay links, and every Pokémon in these tables is from Platinum, so no version column shows.
    expect(doc.querySelector('.bp-mon a')!.getAttribute('href')).toContain('/wiki/Zubat_');
    expect(Array.from(doc.querySelector('.bp-grid')!.querySelectorAll('.bp-head th:not(.bp-hide)'), (th) => th.textContent)).toEqual(['Pokémon', 'Level', 'Rate Morn', 'Rate Day', 'Rate Night']);
    expect(page.html).toContain('Big Pearl');
  });

  it('heads a boss card with the trainer class as the wiki writes it', async () => {
    const card = (trainerClass: string, name: string) => `<div class="partybox"><div class="partytrainer"><div class="partyclass">${trainerClass}</div><div class="partyname">${name}</div><div class="partylocation">Route 1</div></div><div class="PKMNbox"></div></div>`;
    answers['Walkthrough:X/Part_1'] = JSON.stringify({ parse: { title: 'Walkthrough:X/Part 1', pageid: 1, redirects: [], text: `<div class="mw-parser-output">${card('Island Kahuna', 'Hala')}${card('', 'Red')}</div>` } });
    const page = await provider().fetchPage({} as never, { title: 'Part', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:X/Part_1' });
    const doc = await parseHtml(`<body>${page.html}</body>`);
    expect(Array.from(doc.querySelectorAll('.bp-lead'), (lead) => Array.from(lead.querySelectorAll('.bp-name, .bp-sub'), (line) => line.textContent))).toEqual([
      ['Island Kahuna Hala', 'Route 1'],
      ['Red', 'Route 1'],
    ]);
  });

  it('links the sprites and names of rebuilt tables and cards to its species', async () => {
    answers['Walkthrough:X/Part_1'] = fx('plat-part3.json');
    const page = await provider().fetchPage({} as never, { title: 'Part', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:X/Part_1' });
    const doc = await parseHtml(`<body>${page.html}</body>`);
    const species = (el: Element) => bulbapediaSpecies(el.closest('a')?.getAttribute('href') ?? '');
    const sprites = Array.from(doc.querySelectorAll('.bp-chip img, .bp-mon img'));
    expect(sprites.length).toBeGreaterThan(20);
    expect(sprites.map(species)).toEqual(sprites.map((img) => img.getAttribute('alt')));
    const names = Array.from(doc.querySelectorAll('.bp-chip b, .bp-mon > div, .bp-who .bp-name'), (el) => bulbapediaSpecies(el.querySelector('a')?.getAttribute('href') ?? ''));
    expect(names).toContain('Geodude');
    expect(names).not.toContain(undefined);
  });

  it('reads a real chapter\'s tables row by row, keeping only the versions a row is true for', async () => {
    const chapter = async (fixture: string) => {
      answers['Walkthrough:X/Part_1'] = fx(fixture);
      return provider().fetchPage({} as never, { title: 'Part', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:X/Part_1' });
    };
    const plat = await chapter('plat-part3.json');
    const text = htmlToText(plat.html);
    expect(text).toContain('Pokémon: Zubat; Games: Pt; Location: Grass; Level: 3; Rate Morn: 0%; Rate Day: 0%; Rate Night: 10%');
    expect(text).toContain('Item: Memo Pad; Location: Obtained from the Pokétch Company president after obtaining the Coal Badge; Games: Pt');
    expect(text).toContain('Trainer: Darius, Youngster · Reward: ₽144; Pokémon: Geodude♂ Lv.9, Onix♂ Lv.9');
    expect(text).toMatch(/Geodude♂ Lv\.12, Types: Rock, Ground, Ability: Rock Head\n+Rock Throw, Rock · Physical/);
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
    expect(guide.pages[1]!.html).toMatch(/<table class="bp-list bp-trainers"[\s\S]*Bug Catcher/);
  });

  it('a game without chapters is one page, and its art is the infobox box art', async () => {
    answers['Walkthrough:Detective_Pikachu'] = fx('detective-pikachu.json');
    answers['Walkthrough:Pokémon_Red_and_Blue'] = fx('rb-root.json');
    expect((await download('detective pikachu')).kind).toBe('html');
    const [ref] = await provider().listGuides(await game('red and blue'));
    expect(await provider().fetchArtUrl(ref!)).toContain('Red_EN_boxart.png');
  });
});

it('redraws shop, status ailment and shard tables as lists, and leaves other shapes alone', async () => {
  const ware = (name: string, price: number) => `<td><table><tr><td rowspan="2"><img alt="${name}" src="x.png"></td><td>${name}</td></tr><tr><td>$${price}</td></tr></table></td>`;
  const mart = `<table><tr><td><table><tr><th colspan="2">Poké Mart</th></tr><tr>${ware('Potion', 300)}${ware('Antidote', 100)}</tr></table></td></tr></table>`;
  const ailments = '<table><tr><th colspan="2">Ailment</th><th>Effect(s)</th></tr><tr><td><b>BRN</b></td><td>Burn</td><td>Loses HP</td></tr></table>';
  const shards = '<table><tr><th colspan="2">Shard Given</th><th colspan="2">Stone Received</th></tr><tr><td><img src="r.png"></td><td>Red Shard</td><td><img src="f.png"></td><td>Fire Stone</td></tr></table>';
  const pairs = '<table><tr><th colspan="2">PokéNav</th></tr><tr><th>Map</th><td>Hoenn</td></tr></table>';
  answers['Walkthrough:X/Part_1'] = JSON.stringify({ parse: { text: `<div class="mw-parser-output">${mart}${ailments}${shards}${pairs}</div>` } });
  const page = await provider().fetchPage({} as never, { title: 'Part', url: 'https://bulbapedia.bulbagarden.net/wiki/Walkthrough:X/Part_1' });
  const doc = await parseHtml(`<body>${page.html}</body>`);
  expect(htmlToText(page.html)).toMatch(/Poké Mart\nItem: Potion; Price: \$300\nItem: Antidote; Price: \$100\n+Ailment: BRN Burn; Effect\(s\): Loses HP\n+Shard Given: Red Shard; Stone Received: Fire Stone/);
  expect(doc.querySelectorAll('table.bp-facts')).toHaveLength(3);
  // The shop's layout table goes with its grid.
  expect(doc.querySelectorAll('table table')).toHaveLength(0);
  expect(doc.querySelector('.bp-facts [data-type="Fire"]')!.textContent).toBe('BRN');
  expect(doc.querySelector('table:not(.bp-list)')!.textContent).toContain('PokéNav');
});

it.each([
  ['Geodude_(Pok%C3%A9mon)', 'Geodude'],
  ['Geodude_(Pok%C3%A9mon)#Forms', 'Geodude'],
  ['Nidoran%E2%99%80_(Pok%C3%A9mon)', 'Nidoran♀'],
  ['Mr._Mime_(Pok%C3%A9mon)', 'Mr. Mime'],
  ['Farfetch%27d_(Pok%C3%A9mon)', 'Farfetch’d'],
  ['Type:_Null_(Pok%C3%A9mon)', 'Type: Null'],
  ['Flab%C3%A9b%C3%A9_(Pok%C3%A9mon)', 'Flabébé'],
  ['Route_201', undefined],
  ['Pok%C3%A9mon_(species)', undefined],
])('reads the species of /wiki/%s', (page, species) => {
  expect(bulbapediaSpecies(`https://bulbapedia.bulbagarden.net/wiki/${page}`)).toBe(species);
});

it('takes no species from another site', () => expect(bulbapediaSpecies('https://example.com/wiki/Geodude_(Pok%C3%A9mon)')).toBeUndefined());

it('keeps version marks apart from the word they follow in a chapter title', async () => {
  const doc = await parseHtml('<table><tbody><tr><th><a href="/wiki/Walkthrough:X/Part_1">Part 1</a></th><td><i>Naranja Academy<sup>S</sup>/Uva Academy<sup>V</sup></i></td></tr></tbody></table>');
  expect(parseContents(doc)[0]!.title).toBe('Part 1: Naranja Academy S/Uva Academy V');
});

it('keeps a type colour readable on every reader background', () => {
  const luminance = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0);
  const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
  expect(Object.keys(TYPE_COLOURS)).toHaveLength(18);
  for (const [type, [grey, oled, paper]] of Object.entries(TYPE_COLOURS)) {
    expect(Math.min(contrast('#ffffff', grey), contrast('#ffffff', oled), contrast(PAPER_INK, paper)), type).toBeGreaterThanOrEqual(4.5);
  }
});

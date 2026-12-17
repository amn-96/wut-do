import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ContentService, type HttpClient, MemoryGuideStore, ZeldaDungeonProvider, guideKey, imageSize, imageUrls, localizeImages, toViewDoc } from '../src';

const have = (n: string) => existsSync(new URL(`./fixtures/zeldadungeon/${n}`, import.meta.url));
const fx = (n: string) => readFileSync(new URL(`./fixtures/zeldadungeon/${n}`, import.meta.url), 'utf8');
const pages: Record<string, string> = {};
const stub = (): HttpClient => ({
  async get(url) {
    const text = pages[url];
    if (text === undefined) throw new Error(`unexpected url ${url}`);
    return { status: 200, text, url };
  },
});

// Fixtures are real third-party pages and are gitignored: tests skip when absent.
const HAVE = existsSync(new URL('./fixtures/zeldadungeon/home.html', import.meta.url));
const B = 'https://www.zeldadungeon.net';
const alttp = { provider: 'zeldadungeon' as const, id: 'a-link-to-the-past-walkthrough', title: 'A Link to the Past', url: `${B}/a-link-to-the-past-walkthrough/` };
const botw = { provider: 'zeldadungeon' as const, id: 'breath-of-the-wild-walkthrough', title: 'Breath of the Wild', url: `${B}/breath-of-the-wild-walkthrough/` };
const provider = () => new ZeldaDungeonProvider(stub(), { pageDelayMs: 0 });

describe.skipIf(!HAVE)('ZeldaDungeonProvider (real fixtures)', () => {
  it('finds games from the homepage menu: no duplicates, no interactive maps', async () => {
    pages[`${B}/`] = fx('home.html');
    const all = await provider().searchGames('zelda');
    expect(all.length).toBe(19);
    expect(new Set(all.map((g) => g.id)).size).toBe(all.length);
    expect(all.some((g) => /map/i.test(g.title))).toBe(false);
    expect(await provider().searchGames("Majora's Mask")).toEqual([{ provider: 'zeldadungeon', id: 'majoras-mask-walkthrough', title: 'Majora’s Mask', url: `${B}/majoras-mask-walkthrough/` }]);
    expect((await provider().searchGames('link past')).map((g) => g.id)).toEqual(['a-link-to-the-past-walkthrough']);
    expect(await provider().searchGames('chrono trigger')).toEqual([]);
  });

  it('lists the walkthrough, plus other one-level guides when the game page has them', async () => {
    pages[alttp.url] = fx('alttp-root.html');
    expect((await provider().listGuides(alttp)).map((g) => g.id)).toEqual(['a-link-to-the-past-walkthrough']); // the chapters are the walkthrough
    expect((await provider().listGuides(alttp)).filter((g) => g.primary).map((g) => g.id)).toEqual([alttp.id]);
    pages[botw.url] = fx('botw-root.html');
    const guides = await provider().listGuides(botw);
    expect(guides[0]).toMatchObject({ id: botw.id, title: 'Breath of the Wild Walkthrough', format: 'html', url: botw.url });
    expect(guides.slice(1).map((g) => g.id)).toEqual([
      'breath-of-the-wild-walkthrough/shrine-locations', 'breath-of-the-wild-walkthrough/side-quest-catalogue', 'breath-of-the-wild-walkthrough/korok-seed-locations',
      'breath-of-the-wild-walkthrough/downloadable-content', 'breath-of-the-wild-walkthrough/dragon-guide', 'breath-of-the-wild-walkthrough/star-fragment-guide',
    ]);
    expect(guides.every((g) => g.url.startsWith(B))).toBe(true);
    expect(guides.filter((g) => g.primary).map((g) => g.id)).toEqual([botw.id]);
  });

  it('art is the page share image', async () => {
    pages[alttp.url] = fx('alttp-root.html');
    expect(await provider().fetchArtUrl({ ...alttp, gameId: alttp.id } as never)).toBe(`${B}/Zelda03/A-Link-to-the-Past-Walkthrough.jpg`);
  });

  /** Serve the game page and answer every chapter URL with one real chapter page. */
  const download = async (game: typeof alttp, rootFile: string, chapterFile: string) => {
    pages[game.url] = fx(rootFile);
    for (const m of fx(rootFile).matchAll(new RegExp(`href="((?:${B})?/(?:${game.id}/[^"/]+/|wiki/Walkthrough:[^"#]+))"`, 'g'))) pages[new URL(m[1]!, B).href] = fx(chapterFile);
    const progress: number[] = [];
    const [ref] = await provider().listGuides(game);
    const guide = await provider().fetchGuide(ref!, { onProgress: (d) => progress.push(d) });
    if (guide.kind !== 'pages') throw new Error('expected pages');
    return { pages: guide.pages, progress };
  };

  it('downloads an intro page plus every chapter in order, reporting progress', async () => {
    const { pages: got, progress } = await download(alttp, 'alttp-root.html', 'alttp-eastern.html');
    expect(got).toHaveLength(14);
    expect(got.slice(0, 4).map((p) => p.title)).toEqual(['Introduction', 'Chapter 1 – Zelda’s Rescue', 'Chapter 2 – Eastern Palace', 'Chapter 3 – Desert Palace']);
    expect(got[2]!.url).toBe(`${B}/a-link-to-the-past-walkthrough/eastern-palace/`);
    expect(progress.at(-1)).toBe(13);
    const intro = got[0]!.html;
    expect(intro).toContain('Welcome to the Legend of Zelda A Link to the Past Walkthrough');
    expect(intro).toContain(`${B}/Zelda03/A-Link-to-the-Past-Walkthrough.jpg`);
    expect(intro).not.toContain('Chapter 1'); // the chapter list and previews are the contents, not the intro
  });

  it.skipIf(!have('botw-shrines.html') || !have('botw-shrine-guide.html'))('a sub-guide index (shrine list) is a multi-page guide: its own text, then every page below it across all its lists', async () => {
    pages[botw.url] = fx('botw-root.html');
    const ref = (await provider().listGuides(botw)).find((g) => g.id.endsWith('/shrine-locations'))!;
    const shrines = fx('botw-shrines.html');
    pages[ref.url] = shrines;
    const links = [...new Set(Array.from(shrines.matchAll(/<li><a href="(https:\/\/www\.zeldadungeon\.net\/breath-of-the-wild-walkthrough\/shrine-locations\/[^"/]+\/)"/g), (m) => m[1]!))];
    for (const url of links) pages[url] = fx('botw-shrine-guide.html');
    const guide = await provider().fetchGuide(ref);
    if (guide.kind !== 'pages') throw new Error('expected pages');
    expect(guide.pages).toHaveLength(links.length + 1);
    expect(links.length).toBeGreaterThan(100); // more than the first region's list
    expect(guide.pages.slice(0, 3).map((p) => p.title)).toEqual(['Introduction', 'Ja Baij Shrine', 'Keh Namut Shrine']);
    expect(guide.pages[0]!.html).toContain('Below is a listing of all 120 shrines');
    expect(guide.pages[0]!.html).not.toContain('Ja Baij Shrine'); // the list is the contents
    expect(guide.pages[1]!.html).toContain('Location of Shrine');
    expect(guide.pages.some((p) => p.url.includes('/wiki/'))).toBe(false); // links that leave the guide stay links
  });

  it('a game page without a chapter list is one html guide', async () => {
    pages[`${B}/x-walkthrough/`] = '<html><body><div class="content page-content"><p>Hi</p><img src="/a.png"></div></body></html>';
    const game = { provider: 'zeldadungeon' as const, id: 'x-walkthrough', title: 'X', url: `${B}/x-walkthrough/` };
    const [ref] = await provider().listGuides(game);
    expect(await provider().fetchGuide(ref!)).toMatchObject({ kind: 'html', baseUrl: game.url, html: expect.stringContaining(`src="${B}/a.png"`) });
  });

  describe('chapter content', () => {
    const chapter = async (game: typeof alttp, rootFile: string, chapterFile: string) => (await download(game, rootFile, chapterFile)).pages[1]!.html;

    it('keeps text, summary cards, screenshot grids and captions; strips scripts, handlers, empty paragraphs, the chapter nav', async () => {
      const html = await chapter(botw, 'botw-root.html', 'botw-plateau.html');
      expect(html).toContain('<section id="c1_1">');
      expect(html).toContain('class="summary wt-row card"');
      expect(html).toContain('New in this section');
      expect(html).toContain('class="scrn cols-2"');
      expect(html).toContain('Optional: Korok Seeds');
      expect(html).not.toContain('<style>'); // the stylesheet is applied at display time
      expect(html).not.toMatch(/<script|<iframe|onclick|<!--|<p><\/p>/);
      expect(html).not.toContain('Chapter 2 –'); // chapter list repeated on every page
      expect(html).toContain('#c1_7'); // but this chapter's own step list stays
      expect(html).not.toContain('application/ld+json');
    });

    it('makes images absolute https, unwrapped from links to the full-size copy', async () => {
      const html = await chapter(botw, 'botw-root.html', 'botw-plateau.html');
      const imgs = Array.from(html.matchAll(/<img\b[^>]*>/g), (m) => m[0]);
      expect(imgs.length).toBe(103);
      expect(imgs.every((i) => /\ssrc="https:\/\/www\.zeldadungeon\.net\//.test(i) && !/srcset|fetchpriority/.test(i))).toBe(true);
      expect(html).toContain(`${B}/Zelda16/Walkthrough/01/001.jpg`);
      expect(html).toContain(`${B}/GuidePics/Damage_4.gif`); // site writes these as http://
      expect(html).not.toMatch(/<a [^>]*href="[^"]+\.jpg"/);
    });

    it('every image the page shows is captured for offline saving', async () => {
      const html = await chapter(botw, 'botw-root.html', 'botw-plateau.html');
      const urls = imageUrls({ kind: 'pages', pages: [{ title: 'x', url: 'x', html }] });
      expect(urls.length).toBe(81 + 1 + 1); // screenshots, the Thumb banner, the heart icon (one URL, 21 uses)
      expect(urls.every((u) => u.startsWith('https://www.zeldadungeon.net/'))).toBe(true);
    });

    it('keeps links to other chapters absolute so the reader can keep them in the guide', async () => {
      const html = await chapter(alttp, 'alttp-root.html', 'alttp-eastern.html');
      expect(html).toContain('href="https://www.zeldadungeon.net/wiki/Lost_Woods_(A_Link_to_the_Past)"');
      expect(html).toContain('Armos Knights');
    });
  });

  describe('MediaWiki walkthroughs (#14)', () => {
    const eow = { provider: 'zeldadungeon' as const, id: 'echoes-of-wisdom-walkthrough-guide', title: 'Echoes of Wisdom', url: `${B}/echoes-of-wisdom-walkthrough-guide/` };
    const totk = { provider: 'zeldadungeon' as const, id: 'tears-of-the-kingdom-walkthrough', title: 'Tears of the Kingdom', url: `${B}/tears-of-the-kingdom-walkthrough/` };

    it('both games are in the homepage menu', async () => {
      pages[`${B}/`] = fx('home.html');
      expect((await provider().searchGames('echoes')).map((g) => g.id)).toEqual([eow.id]);
      expect((await provider().searchGames('tears kingdom')).map((g) => g.id)).toEqual([totk.id]);
    });

    it('the wiki walkthrough pages are the chapters, in order, after an introduction', async () => {
      const { pages: got, progress } = await download(eow, 'eow-root.html', 'eow-suthorn-forest.html');
      expect(got).toHaveLength(16);
      expect(got.slice(0, 3).map((p) => p.title)).toEqual(['Introduction', 'Chapter 1 – Suthorn Forest', 'Chapter 2 – Suthorn Ruins']);
      expect(got[2]!.url).toBe(`${B}/wiki/Walkthrough:Suthorn%20Ruins%20(Echoes%20of%20Wisdom)`);
      expect(progress.at(-1)).toBe(15);
      expect(got[0]!.html).toContain('Welcome to our Echoes of Wisdom Walkthrough');
      expect(got[0]!.html).not.toContain('Chapter 1');
    });

    it.skipIf(!have('totk-fire-temple.html'))('a game page with a few wiki walkthroughs among many other wiki links keeps only those as chapters', async () => {
      const { pages: got } = await download(totk, 'totk-root.html', 'totk-fire-temple.html');
      expect(got.map((p) => p.title)).toEqual(['Introduction', 'Wind Temple', 'Fire Temple', 'Water Temple', 'Lightning Temple']);
      expect(got[1]!.html).toContain('Fire Temple');
    });

    it('strips the wiki chrome and shows the images', async () => {
      const html = (await download(eow, 'eow-root.html', 'eow-suthorn-forest.html')).pages[1]!.html;
      expect(html).toContain('Suthorn Forest Walkthrough');
      expect(html).toContain('class="gallerybox"');
      expect(html).not.toMatch(/mw-editsection|id="toc"|navbox|infobox|printfooter|catlinks|lazy-image-placeholder|<noscript|onclick|<script/);
      expect(html).not.toContain('Suthorn Ruins</a></li>'); // the chapter list repeated on every page
      const imgs = Array.from(html.matchAll(/<img\b[^>]*>/g), (m) => m[0]);
      expect(imgs.length).toBe(48);
      expect(imgs.every((i) => /\ssrc="https:\/\/www\.zeldadungeon\.net\/wiki\/images\//.test(i))).toBe(true);
      expect(html).not.toMatch(/<a [^>]*mw-file-description/);
    });
  });

  describe('offline', () => {
    const bytes = (n: string) => new Uint8Array(readFileSync(new URL(`./fixtures/zeldadungeon/${n}`, import.meta.url)));

    it('reads image sizes from the file headers', () => {
      expect(imageSize(bytes('img1.png'))).toEqual({ width: 256, height: 224 });
      expect(imageSize(bytes('b1.jpg'))).toEqual({ width: 640, height: 363 });
    });

    it('saving a guide stores every image it shows, stamps real sizes, and the saved copy reads without the network', async () => {
      pages[botw.url] = fx('botw-root.html');
      for (const m of fx('botw-root.html').matchAll(/href="(?:https:\/\/www\.zeldadungeon\.net)?(\/breath-of-the-wild-walkthrough\/[^"/]+\/)"/g)) pages[B + m[1]] = fx('botw-plateau.html');
      const fetched: string[] = [];
      const http: HttpClient = {
        get: stub().get,
        async getBytes(url) { fetched.push(url); return { status: 200, type: url.endsWith('.gif') ? 'image/gif' : 'image/jpeg', bytes: bytes('b1.jpg') }; },
      };
      const svc = new ContentService([new ZeldaDungeonProvider(http, { pageDelayMs: 0 })], undefined, { http });
      const [ref] = await svc.listGuides(botw);
      const saved = await svc.getGuide(ref!);
      if (saved.kind !== 'pages') throw new Error('expected pages');
      const urls = imageUrls(saved);
      expect(Object.keys(saved.assets ?? {}).sort()).toEqual([...urls].sort());
      expect(fetched.length).toBe(urls.length); // each distinct image once, however many pages repeat it
      expect(saved.pages[1]!.html).toMatch(/<img width="640" height="363"[^>]*Zelda16\/Walkthrough\/01\/001\.jpg/);

      const doc = toViewDoc((await svc.getGuide(ref!))!);
      if (doc.kind !== 'pages') throw new Error('expected pages');
      const local = (u: string) => (doc.assets?.[u] ? `blob:${u.split('/').at(-1)}` : undefined);
      const shown = localizeImages(doc.pages[1]!.html, local);
      expect(Array.from(shown.matchAll(/<img\b[^>]*?\ssrc="([^"]+)"/g), (m) => m[1]!).every((s) => s.startsWith('blob:'))).toBe(true);
    });
  });

  describe('reader colours', () => {
    const SITE_COLOUR = /\s(bgcolor|color|text|link|vlink|alink|background|bordercolor)=|style="[^"]*(color|background|border(-\w+)?\s*:|outline\s*:)/i;
    const single = async (url: string, html: string) => {
      pages[url] = html;
      const guide = await provider().fetchGuide({ provider: 'zeldadungeon', gameId: 'x', id: 'x', title: 'x', format: 'html', url });
      if (guide.kind !== 'html') throw new Error('expected html');
      return guide.html;
    };

    for (const name of ['alttp-eastern', 'botw-plateau', 'oot-forest-temple', 'botw-shrines', 'botw-shrine-guide', 'eow-suthorn-forest', 'totk-fire-temple']) {
      it.skipIf(!have(`${name}.html`))(`${name} carries no site colours`, async () => {
        const html = await single(`${B}/${name}/`, fx(`${name}.html`));
        expect(html).toMatch(/walkthrough/i);
        expect(html).not.toMatch(SITE_COLOUR);
      });
    }

    it.skipIf(!have('botw-shrines.html'))('the stylesheet comes with the view; a guide saved with its old baked style shows only the current one', async () => {
      const svc = new ContentService([provider()]);
      const ref = { provider: 'zeldadungeon' as const, gameId: 'x', id: 'x', title: 'x', format: 'html' as const, url: `${B}/x-walkthrough/` };
      pages[ref.url] = fx('botw-shrines.html');
      const fresh = await svc.view(ref);
      if (fresh.kind !== 'html') throw new Error('expected html');
      expect(fresh.html).not.toContain('<style>');
      expect(fresh.css).toContain('--zd-dim');

      const store = new MemoryGuideStore();
      await store.put(guideKey(ref), { kind: 'html', html: '<style>.summary{background:#fffbe6}</style><p>hi</p>', baseUrl: ref.url });
      const old = new ContentService([provider()], store);
      const saved = await old.view(ref);
      expect(saved).toMatchObject({ kind: 'html', html: '<p>hi</p>', css: fresh.css });
    });

    it('strips colour attributes and painting declarations but keeps layout', async () => {
      const html = await single(`${B}/y/`, '<div class="page-content"><table bgcolor="#fff" width="50%"><tr><td style="color: #000; width: 10px; BACKGROUND-COLOR:red; border: 1px solid red; float:left">a <font color="red" size="2">b</font></td></tr></table><p style="background: url(x.png)">c</p></div>');
      expect(html).toContain('<table width="50%">');
      expect(html).toContain('<td style="width: 10px; float:left">');
      expect(html).toContain('<font size="2">b</font>');
      expect(html).toContain('<p>c</p>');
    });
  });
});

describe('ZeldaDungeonProvider view', () => {
  it('names the elements that mark where an item is mentioned, which is a link outside the summary box', () => {
    const view = provider().view(toViewDoc({ kind: 'pages', pages: [{ title: 'Chapter 2', url: 'x', html: '' }] }));
    expect(view).toMatchObject({ kind: 'pages', itemMention: expect.stringContaining(':not(aside a)') });
  });
});

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type Game, type GuideRef, type HttpClient, SteamProvider, findPage, imageUrls } from '../src';

const fx = (name: string) => readFileSync(new URL(`./fixtures/steam/${name}`, import.meta.url), 'utf8');
const provider = (pages: Record<string, string>) => new SteamProvider({
  async get(url) {
    const match = Object.keys(pages).find((part) => url.includes(part));
    if (!match) throw new Error(`unexpected url ${url}`);
    return { status: 200, text: pages[match]!, url };
  },
} satisfies HttpClient);

const game: Game = { provider: 'steam', id: '1245620', title: 'ELDEN RING', platform: 'PC', url: 'https://steamcommunity.com/app/1245620/guides/' };
const guide = (id: string): GuideRef => ({ provider: 'steam', id, gameId: '1', title: 'Guide', format: 'html', url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${id}` });
const page = (body: string) => `<html><body><div class="guide subSections"><div class="subSection detailBox" id="11"><div class="subSectionTitle"> One </div><div class="subSectionDesc">${body}</div></div></div></body></html>`;
const fetchBody = async (body: string) => {
  const content = await provider({ 'id=7': page(body) }).fetchGuide(guide('7'));
  return content.kind === 'pages' ? content.pages[0]!.html : '';
};
const PROSE = 'Head east past the lake and take the lift. '.repeat(12);

describe('SteamProvider', () => {
  it('goes straight to a known app id without searching', async () => {
    expect(await provider({}).searchGames('Chrono Trigger', { steam: 613830 })).toEqual([
      { provider: 'steam', id: '613830', title: 'Chrono Trigger', platform: 'PC', url: 'https://steamcommunity.com/app/613830/guides/' },
    ]);
  });

  it('refuses a guide that is only a link, but keeps one that is only pictures', async () => {
    await expect(fetchBody('<a class="bb_link" href="https://maps.example/">My map</a>')).rejects.toThrow(/only a link or a video/);
    expect(await fetchBody('<img src="https://images.steamusercontent.com/ugc/1/A/">')).toContain('<img');
  });

  it('unwraps outbound links and keeps links to its own sections inside the guide', async () => {
    const html = await fetchBody(`${PROSE}<a class="bb_link" href="https://steamcommunity.com/linkfilter/?u=https%3A%2F%2Fwiki.example%2FMap%3Fa%3D1">map</a><span class="bb_link_host">[wiki.example]</span><a href="https://steamcommunity.com/sharedfiles/filedetails/?id=7#22">next</a>`);
    expect(html).toContain('href="https://wiki.example/Map?a=1"');
    expect(html).not.toContain('[wiki.example]');
    const next = /href="([^"]*section=22)"/.exec(html)![1]!.replace(/&amp;/g, '&');
    const url = (section: number) => `https://steamcommunity.com/sharedfiles/filedetails/?id=7&section=${section}`;
    expect(findPage([{ title: '', html: '', url: url(11) }, { title: '', html: '', url: url(22) }], next)).toBe(1);
  });

  it('turns an embedded video into a link', async () => {
    expect(await fetchBody(`${PROSE}<iframe src="https://www.youtube.com/embed/abc-123?fs=1"></iframe>`)).toContain('<a href="https://www.youtube.com/watch?v=abc-123">');
  });
});

describe.skipIf(!existsSync(new URL('./fixtures/steam/list-elden-ring.html', import.meta.url)))('SteamProvider (real fixtures)', () => {
  it('puts the exact title above the sequel Steam lists first', async () => {
    const games = await provider({ '/SearchApps/': fx('search-hades.json') }).searchGames('hades');
    expect(games.slice(0, 2).map((g) => g.title)).toEqual(['Hades', 'Hades II']);
  });

  it('lists rated guides with authors and leaves out the interactive map', async () => {
    const guides = await provider({ '/app/1245620/guides/': fx('list-elden-ring.html') }).listGuides(game);
    expect(guides).toHaveLength(29);
    expect(guides[0]).toMatchObject({ id: '2785187510', title: 'Elden Ring 100% Achievement Guide', author: 'ponkberry', score: 5 });
    expect(guides.map((g) => g.title)).not.toContain('Interactive Map');
  });

  it('reads the long Hollow Knight guide as 36 sections with their full-size images, each downloaded with its section', async () => {
    const seen: string[] = [];
    const content = await provider({ 'id=3005043947': fx('guide-hollow-knight.html') }).fetchGuide(guide('3005043947'), { onPage: async (p) => { seen.push(p.title); } });
    if (content.kind !== 'pages') throw new Error('expected pages');
    expect(content.pages).toHaveLength(36);
    expect(seen.at(-1)).toBe('Chapter 30 - Godhome');
    expect(imageUrls(content)).toHaveLength(207);
    expect(content.pages.map((p) => p.html).join('')).not.toMatch(/modalContentLink|<script|data-/);
  });

  it('hides spoilers', async () => {
    const content = await provider({ 'id=2763827450': fx('guide-elden-ring.html') }).fetchGuide(guide('2763827450'));
    const html = content.kind === 'pages' ? content.pages.map((p) => p.html).join('') : '';
    expect(html.match(/class="gs-spoiler"/g)).toHaveLength(14);
  });
});

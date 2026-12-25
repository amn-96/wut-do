import { resolveUrl } from '../../html';
import { type Game, type GuideContent, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { absolutizeUrls, fetchDoc, fetchText } from '../shared';
import { raNames } from '.';

const WIKI = 'https://github.com/RetroAchievements/guides/wiki';
const RAW = 'https://raw.githubusercontent.com/wiki/RetroAchievements/guides';

export interface WikiGuide { raId: string; title: string; platform: string; kind: string; url: string }

/** A console page's table: `|Game|[Full](link)|[319](https://retroachievements.org/game/319)`. Links are absolute or bare page names. */
const ROW = /^\|\s*(.+?)\s*\|\s*\[(.+?)\]\((\S+?)\)\s*\|\s*\[\d+\]\(https:\/\/retroachievements\.org\/game\/(\d+)\)/;
const KINDS: Record<string, string> = { Full: 'Full guide', '[m]': 'Missable achievements' };

export const parseConsolePage = (markdown: string, platform: string): WikiGuide[] =>
  markdown.split('\n').flatMap((line) => {
    const m = ROW.exec(line.trim());
    if (!m) return [];
    const [, title, kind, link, raId] = m as unknown as string[];
    // "./" keeps a page name with a colon from reading as a URL scheme
    return [{ raId: raId!, title: title!.replace(/\\\|/g, '|'), platform, kind: KINDS[kind!] ?? kind!, url: resolveUrl(link!.startsWith('http') ? link! : `./${link}`, `${WIKI}/`) }];
  });

/**
 * The official RetroAchievements set guides, a GitHub wiki: no login needed. `Home` lists the console pages, each a table of
 * guides by game, which together are the search index. A guide is one rendered wiki page; further pages it links open externally.
 */
export class RetroAchievementsGuideProvider implements GuideProvider {
  readonly id = 'retroachievements' as const;
  readonly name = 'RetroAchievements';
  private index?: Promise<WikiGuide[]>;
  constructor(private http: HttpClient) {}

  private guides(): Promise<WikiGuide[]> {
    this.index ??= this.loadIndex().catch((e) => { this.index = undefined; throw e; });
    return this.index;
  }

  private async loadIndex(): Promise<WikiGuide[]> {
    const home = await fetchText(this.http, this.id, `${RAW}/Home.md`);
    const consoles = [...home.matchAll(/^\* \[(.+?)\]\((.+?)\)\s*$/gm)].filter(([, , page]) => !/^(Misc|WIP)/.test(page!));
    const pages = await Promise.all(consoles.map(async ([, label, page]) => parseConsolePage(await fetchText(this.http, this.id, `${RAW}/${page}.md`), label!.split('/')[0]!)));
    return pages.flat();
  }

  async searchGames(query: string): Promise<Game[]> {
    const words = raNames(query)[0]!.split(' ');
    const found = (await this.guides()).filter((g) => raNames(g.title).some((name) => words.every((w) => name.includes(w))));
    return [...new Map(found.map((g) => [g.raId, { provider: this.id, id: g.raId, title: g.title, platform: g.platform, url: g.url }])).values()];
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    return (await this.guides()).filter((g) => g.raId === game.id).map((g, i) => ({
      provider: this.id, gameId: g.raId, id: g.url.slice(WIKI.length + 1), title: `${g.title}: ${g.kind}`, platform: g.platform, primary: i === 0, format: 'html' as const, url: g.url,
    }));
  }

  async fetchGuide(ref: GuideRef): Promise<GuideContent> {
    const body = (await fetchDoc(this.http, this.id, ref.url)).querySelector('.markdown-body');
    if (!body) throw new ProviderError(this.id, 'parse', `no wiki page at ${ref.url}`);
    body.querySelectorAll('a.anchor, svg, script, style, clipboard-copy').forEach((n) => n.remove());
    body.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) if (/^(on|data-|style$)/i.test(attr.name)) el.removeAttribute(attr.name);
    });
    absolutizeUrls(body, ref.url);
    return { kind: 'html', html: body.innerHTML.trim(), baseUrl: ref.url };
  }
}

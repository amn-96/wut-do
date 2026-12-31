import type { ViewDoc } from '../../content/view';
import { type FetchGuideOptions, type Game, type GuideContent, type GuidePage, type GuideProvider, type GuideRef, type HttpClient, type KnownIds, ProviderError } from '../../types';
import { absolutizeUrls, fetchDoc, fetchText } from '../shared';
import { STEAM_CSS } from './style';

const BASE = 'https://steamcommunity.com';
const guideUrl = (id: string) => `${BASE}/sharedfiles/filedetails/?id=${id}`;
/** A query parameter rather than Steam's own `#<section>`, because `findPage` ignores fragments and every section would match page one. */
const sectionUrl = (id: string, section: string) => `${guideUrl(id)}&section=${section}`;

/** Guides with no reading in them. The listing says nothing about a guide's body, so only titles that admit it are caught here. */
const NOT_TEXT = /\binteractive map\b|\bvideos?\b|\byoutube\b/i;
/** A guide without images and with less text than this only points somewhere else. */
const MIN_TEXT = 400;
const HEADINGS = { h1: 'h2', h2: 'h3', h3: 'h4' };

/**
 * Steam Community guides, public without a login. Checked against real pages 2026-12-28 (test/fixtures/steam).
 * - A game's id is its Steam app id. Mature games answer with a warning unless `SITE_COOKIES` (http.ts) is sent.
 * - A guide is one page of `.subSection`s, returned as pages so images download per section and the reader fills them in as it scrolls.
 * - Guide pages answer 429 to any request with `accept-encoding: identity`, however few there are.
 */
export class SteamProvider implements GuideProvider {
  readonly id = 'steam' as const;
  readonly name = 'Steam';
  constructor(private http: HttpClient) {}

  /** A known app id is the game. By name, exact titles go first: Steam puts "Hades II" above "Hades". */
  cachedQuery(address: string): string | undefined {
    const url = new URL(address);
    const query = url.origin === BASE && url.pathname.match(/^\/actions\/SearchApps\/(.+)$/)?.[1];
    if (query) return decodeURIComponent(query);
  }

  async searchGames(query: string, known: KnownIds = {}): Promise<Game[]> {
    if (known.steam) return [this.game(String(known.steam), query)];
    const apps: Array<{ appid: string; name: string }> = JSON.parse(await fetchText(this.http, this.id, `${BASE}/actions/SearchApps/${encodeURIComponent(query)}`));
    const exact = (name: string) => Number(plain(name) === plain(query));
    return apps.sort((a, b) => exact(b.name) - exact(a.name)).map((app) => this.game(app.appid, app.name));
  }

  private game = (id: string, title: string): Game => ({ provider: this.id, id, title, platform: 'PC', url: `${BASE}/app/${id}/guides/` });

  /** The 30 top rated English guides. */
  async listGuides(game: Game): Promise<GuideRef[]> {
    const doc = await fetchDoc(this.http, this.id, `${game.url}?browsefilter=toprated&requiredtags%5B%5D=English&p=1`);
    return Array.from(doc.querySelectorAll('a.workshopItemCollection'), (row) => {
      const id = row.getAttribute('data-publishedfileid')!;
      const stars = /(\d)-star/.exec(row.querySelector('.fileRating')?.getAttribute('src') ?? '')?.[1];
      return {
        provider: this.id, gameId: game.id, id, title: text(row, '.workshopItemTitle'), author: text(row, '.workshopItemAuthorName'),
        platform: game.platform, format: 'html' as const, url: guideUrl(id), score: stars ? Number(stars) : undefined,
      };
    }).filter((ref) => !NOT_TEXT.test(ref.title));
  }

  view(doc: ViewDoc): ViewDoc {
    return doc.kind === 'pages' ? { ...doc, css: STEAM_CSS } : doc;
  }

  async fetchArtUrl(ref: GuideRef): Promise<string> {
    return `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${ref.gameId}/library_600x900.jpg`;
  }

  async fetchGuide(ref: GuideRef, opts: FetchGuideOptions = {}): Promise<GuideContent> {
    const doc = await fetchDoc(this.http, this.id, ref.url);
    const sections = Array.from(doc.querySelectorAll('.guide.subSections > .subSection'));
    if (!sections.length) throw new ProviderError(this.id, 'parse', `no guide at ${ref.url}`);
    const bodies = sections.map((section) => section.querySelector('.subSectionDesc')!);
    bodies.forEach((body) => clean(body, ref));
    if (bodies.every((body) => !body.querySelector('img')) && bodies.reduce((length, body) => length + body.textContent!.trim().length, 0) < MIN_TEXT) {
      throw new ProviderError(this.id, 'parse', 'This guide is only a link or a video, so there is nothing to save.');
    }
    const pages: GuidePage[] = sections.map((section, i) => ({ title: text(section, '.subSectionTitle'), url: sectionUrl(ref.id, section.id), html: bodies[i]!.innerHTML.trim() }));
    for (const [i, page] of pages.entries()) {
      opts.onProgress?.(i + 1, pages.length);
      await opts.onPage?.(page);
    }
    return { kind: 'pages', pages };
  }
}

const plain = (title: string) => title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const text = (el: Element, selector: string) => el.querySelector(selector)?.textContent?.trim() ?? '';

/** Turns Steam's markup into the reader's: real headings, spoilers, plain links, and images outside the link that would take their tap. */
function clean(body: Element, ref: GuideRef): void {
  body.querySelectorAll('iframe[src*="youtube"]').forEach((video) => {
    const link = body.ownerDocument.createElement('a');
    link.setAttribute('href', video.getAttribute('src')!.replace(/\/embed\/([\w-]+).*/, '/watch?v=$1'));
    link.textContent = 'Watch the video on YouTube';
    video.replaceWith(link);
  });
  body.querySelectorAll('script, style, iframe, .bb_link_host, div[style*="clear"]').forEach((el) => el.remove());
  body.querySelectorAll('a.modalContentLink').forEach((link) => {
    link.querySelector('img')?.setAttribute('src', link.getAttribute('href')!);
    link.replaceWith(...Array.from(link.childNodes));
  });
  for (const [bbcode, tag] of Object.entries(HEADINGS)) {
    body.querySelectorAll(`.bb_${bbcode}`).forEach((el) => {
      const heading = body.ownerDocument.createElement(tag);
      heading.append(...Array.from(el.childNodes));
      el.replaceWith(heading);
    });
  }
  body.querySelectorAll('.bb_spoiler').forEach((el) => el.setAttribute('class', 'gs-spoiler'));
  absolutizeUrls(body, ref.url);
  body.querySelectorAll('a[href]').forEach((link) => {
    const url = new URL(link.getAttribute('href')!, ref.url);
    const target = url.pathname === '/linkfilter/' ? url.searchParams.get('u') ?? url.searchParams.get('url') : null;
    if (target) link.setAttribute('href', target);
    else if (url.searchParams.get('id') === ref.id && /^#\d+$/.test(url.hash)) link.setAttribute('href', sectionUrl(ref.id, url.hash.slice(1)));
  });
  body.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) if (/^(on|data-|style$|target$|rel$)/i.test(attr.name)) el.removeAttribute(attr.name);
  });
}

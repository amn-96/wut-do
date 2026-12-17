import type { ViewDoc } from '../../content/view';
import { resolveUrl } from '../../html';
import { type FetchGuideOptions, type Game, type GuideContent, type GuidePage, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { fetchDoc, fetchDocRetrying, sleep } from '../shared';
import { ZD_CSS } from './style';

const BASE = 'https://www.zeldadungeon.net';

/**
 * Selectors verified against real pages (test/fixtures/zeldadungeon, captured 2026-12-14); fetching needs a real browser engine
 * (Cloudflare, see docs/ARCHITECTURE.md). The site is WordPress and Zelda-only, so there is no search endpoint: games are the
 * homepage's `#menu-games` entries (`/<game>-walkthrough/`), and `searchGames` filters them.
 * - A game's page lists its chapters in the first `ul` of links one level below it (`/<game>-walkthrough/<chapter>/`); the chapters
 *   are the walkthrough. Other one-level links on the page (BotW: shrines, side quests, korok seeds, DLC) are separate guides.
 * - Page body is `.content.page-content`: `div.walkthrough` > screenshot grids (`.scrn > .outwrap > .inwrap > img`), `section#cN_M`
 *   per step with a `.summary` card, text, and a chapter-nav `ul` before and after. Images are same-host and often `http://`.
 * - Newer games (Tears of the Kingdom, Echoes of Wisdom, captured 2026-12-16) keep their game page on WordPress but their chapters on the
 *   MediaWiki (`/wiki/Walkthrough:<name>`, body `#mw-content-text`, mobile-skin sections, lazy images as `.lazy-image-placeholder[data-mw-src]`,
 *   galleries, a `.infobox` repeating the chapter list, edit links, a TOC and a `.navbox`). The game page lists them like any chapter list.
 */
/** Items are hyperlinked to their wiki page where they are first used; the "New in this section" `<aside>` links them all, so it does not count. */
const ITEM_MENTION = 'a[href*="/wiki/"]:not(aside a)';

export class ZeldaDungeonProvider implements GuideProvider {
  readonly id = 'zeldadungeon' as const;
  readonly name = 'Zelda Dungeon';
  private menu?: Promise<Game[]>;
  /** `pageDelayMs`: pause between chapter requests. `retryDelaysMs`: backoff for a blocked chapter. */
  constructor(private http: HttpClient, private opts: { pageDelayMs?: number; retryDelaysMs?: number[] } = {}) {}

  async searchGames(query: string): Promise<Game[]> {
    const words = normalize(query).split(' ').filter(Boolean);
    // Titles omit the series name, so "zelda" should still find everything.
    return (await this.games()).filter((g) => { const hay = `the legend of zelda ${normalize(g.title)}`; return words.every((w) => hay.includes(w)); });
  }

  private games(): Promise<Game[]> {
    this.menu ??= fetchDoc(this.http, this.id, `${BASE}/`).then(parseGames, (e) => { this.menu = undefined; throw e; });
    return this.menu;
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    const doc = await fetchDoc(this.http, this.id, game.url);
    const root = rootPath(game.url);
    const base = { provider: this.id, gameId: game.id, format: 'html' as const };
    const guides: GuideRef[] = [{ ...base, id: game.id, title: `${game.title} Walkthrough`, section: 'Walkthrough', primary: true, url: game.url }];
    const chapters = new Set(chapterLinks(doc, root).map((c) => c.url));
    for (const a of Array.from(doc.querySelectorAll('.page-content a[href]'))) {
      const url = resolveUrl(a.getAttribute('href')!, BASE).split('#')[0]!;
      const path = new URL(url).pathname;
      if (!path.startsWith(root) || path === root || path.slice(root.length).split('/').filter(Boolean).length !== 1) continue;
      if (chapters.has(url) || guides.some((g) => g.url === url)) continue;
      guides.push({ ...base, id: path.replace(/^\/|\/$/g, ''), title: a.textContent?.trim() || url, section: 'More guides', url });
    }
    return guides;
  }

  /** Guides saved before the stylesheet moved to display time start with their own baked `<style>`; drop it so only the current CSS applies. */
  view(doc: ViewDoc): ViewDoc {
    const unbake = (html: string) => html.replace(/^<style>[\s\S]*?<\/style>/, '');
    if (doc.kind === 'html') return { ...doc, html: unbake(doc.html), css: ZD_CSS };
    if (doc.kind === 'pages') return { ...doc, pages: doc.pages.map((p) => ({ ...p, html: unbake(p.html) })), css: ZD_CSS, itemMention: ITEM_MENTION };
    return doc;
  }

  async fetchArtUrl(ref: GuideRef): Promise<string | undefined> {
    const doc = await fetchDoc(this.http, this.id, `${BASE}/${ref.gameId}/`);
    return doc.querySelector('meta[property="og:image"]')?.getAttribute('content') ?? undefined;
  }

  async fetchGuide(ref: GuideRef, opts: FetchGuideOptions = {}): Promise<GuideContent> {
    const rootDoc = await fetchDoc(this.http, this.id, ref.url);
    const root = rootPath(ref.url);
    const chapters = ref.id === ref.gameId ? chapterLinks(rootDoc, root) : subGuidePages(rootDoc, root);
    if (!chapters.length) return { kind: 'html', html: cleanPage(rootDoc, ref.url, root), baseUrl: ref.url };
    const pages: GuidePage[] = [{ title: 'Introduction', url: ref.url, html: cleanPage(rootDoc, ref.url, root, 'intro') }];
    await opts.onPage?.(pages[0]!);
    for (const [i, chapter] of chapters.entries()) {
      await sleep(this.opts.pageDelayMs ?? 500);
      const doc = await fetchDocRetrying(this.http, this.id, chapter.url, this.opts.retryDelaysMs ?? [10_000, 30_000]);
      const page = { title: chapter.title, url: chapter.url, html: cleanPage(doc, chapter.url, root) };
      pages.push(page);
      opts.onProgress?.(i + 1, chapters.length);
      await opts.onPage?.(page);
    }
    return { kind: 'pages', pages };
  }
}

const normalize = (s: string) => s.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const rootPath = (url: string) => new URL(url).pathname;
/** Site colours the reader themes must win over: legacy attributes, and style declarations that paint (the border shorthands carry a colour). */
const COLOR_ATTRS = /^(bgcolor|color|text|link|vlink|alink|background|bordercolor)$/i;
const COLOR_DECL = /color|^background|^(border|outline)(-(top|right|bottom|left))?$|^(fill|stroke)$/i;

/** Exposed for tests: the homepage's game menu (desktop and mobile copies de-duplicated, interactive maps left out). */
export function parseGames(doc: Document): Game[] {
  const out = new Map<string, Game>();
  for (const a of Array.from(doc.querySelectorAll('#menu-games a[href]'))) {
    const url = resolveUrl(a.getAttribute('href')!, BASE);
    const id = new URL(url).pathname.replace(/^\/|\/$/g, '');
    if (/walkthrough/.test(id) && !out.has(id)) out.set(id, { provider: 'zeldadungeon', id, title: a.textContent?.trim() ?? id, url });
  }
  return [...out.values()];
}

/** Chapter entries of a list whose items link one level below the game, or to a wiki `Walkthrough:` page (a chapter's own page has its current chapter unlinked), else none. */
function chapterItems(ul: Element, root: string): Array<{ title: string; url: string }> {
  const items = Array.from(ul.children).flatMap((li) => {
    const a = Array.from(li.children).find((c) => c.tagName === 'A');
    const url = a?.getAttribute('href') && resolveUrl(a.getAttribute('href')!, BASE);
    return url && (isChapter(url, root) || isWikiWalkthrough(url)) ? [{ title: li.textContent?.replace(/\s+/g, ' ').trim() ?? url, url }] : [];
  });
  return items.length > 1 && ul.children.length - items.length <= 1 ? items : [];
}

/** The ordered chapters of a game page: the first list of chapter links. */
export function chapterLinks(doc: Document, root: string): Array<{ title: string; url: string }> {
  for (const ul of Array.from(doc.querySelectorAll('.page-content ul'))) {
    const items = chapterItems(ul, root);
    if (items.length) return items;
  }
  return [];
}

/** Newer games (Tears of the Kingdom, Echoes of Wisdom) keep their chapters on the MediaWiki at `/wiki/Walkthrough:<name>`. */
const isWikiWalkthrough = (url: string) => { const u = new URL(url); return !u.hash && /^\/wiki\/Walkthrough:/.test(decodeURIComponent(u.pathname)); };
/** The pages one level below a sub-guide index (BotW shrine list: grouped under region headings in several lists), in page order; the index's own links to its pages are all there is to go by. */
function subGuidePages(doc: Document, root: string): Array<{ title: string; url: string }> {
  const pages = new Map<string, string>();
  for (const a of Array.from(doc.querySelectorAll('.page-content a[href]'))) {
    const url = resolveUrl(a.getAttribute('href')!, BASE).split('#')[0]!;
    const title = a.textContent?.trim();
    if (title && isChapter(url, root) && !pages.has(url)) pages.set(url, title);
  }
  return pages.size > 1 ? Array.from(pages, ([url, title]) => ({ title, url })) : [];
}

const isChapter = (url: string, root: string) => { const p = new URL(url).pathname; return p.startsWith(root) && p.length > root.length && p.slice(root.length).replace(/\/$/, '').indexOf('/') < 0; };

/**
 * The page body without site chrome (nav, sidebar, comments and ads sit outside `.page-content`). Inside it: scripts, embeds and
 * handlers and site colours (colour attributes, painting style declarations) go, so the reader theme decides every colour; the chapter list repeated above and below every chapter is dropped (the reader has its own contents) except the
 * current chapter's own step list; empty `<p>`s go (the site spaces with them); images become absolute https and unwrapped
 * from links to their full-size copy. `intro` keeps only what precedes the first heading or list.
 */
function cleanPage(doc: Document, url: string, root: string, intro?: 'intro'): string {
  const body = doc.querySelector('.page-content, #mw-content-text');
  if (!body) throw new ProviderError('zeldadungeon', 'parse', `no .page-content or #mw-content-text at ${url}`);
  if (intro) {
    const cut = Array.from(body.children).findIndex((n) => /^(H[1-6]|UL)$/.test(n.tagName));
    if (cut >= 0) Array.from(body.children).slice(cut).forEach((n) => n.remove());
  }
  body.querySelectorAll('.lazy-image-placeholder').forEach((span) => {
    const img = doc.createElement('img');
    img.setAttribute('src', span.getAttribute('data-mw-src')!);
    img.setAttribute('alt', span.getAttribute('data-alt') ?? '');
    span.replaceWith(img);
  });
  body.querySelectorAll('script, style, iframe, noscript, form, ins, [data-fuse], .adsbygoogle, .mw-editsection, .toc, .navbox, .indicator').forEach((n) => n.remove());
  body.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) if (/^on/i.test(attr.name) || COLOR_ATTRS.test(attr.name)) el.removeAttribute(attr.name);
    const style = el.getAttribute('style');
    if (style === null) return;
    const layout = style.split(';').map((d) => d.trim()).filter((d) => d && !COLOR_DECL.test(d.split(':')[0]!)).join('; ');
    if (layout) el.setAttribute('style', layout); else el.removeAttribute('style');
  });
  let navs = 0;
  for (const ul of Array.from(body.querySelectorAll('ul, ol'))) {
    if (!chapterItems(ul, root).length) continue;
    const steps = navs++ === 0 ? ul.querySelector('li > ul') : null;
    if (steps) ul.replaceWith(steps); else (ul.closest('.infobox') ?? ul).remove();
  }
  for (const img of Array.from(body.querySelectorAll('img'))) {
    const src = img.getAttribute('data-src') || img.getAttribute('src');
    if (!src) { img.remove(); continue; }
    img.setAttribute('src', absolute(src, url));
    ['srcset', 'sizes', 'data-src', 'decoding', 'fetchpriority'].forEach((a) => img.removeAttribute(a));
    const link = img.parentElement;
    if (link?.tagName === 'A' && (link.classList.contains('mw-file-description') || /\.(jpe?g|png|gif|webp)(\?|$)/i.test(link.getAttribute('href') ?? ''))) link.replaceWith(img);
  }
  for (const a of Array.from(body.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href')!;
    if (!href.startsWith('#') && !/^(javascript|mailto):/i.test(href)) a.setAttribute('href', absolute(href, url));
  }
  body.querySelectorAll('p').forEach((p) => { if (!p.childNodes.length) p.remove(); });
  return body.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
}

/** Absolute URL; the site's own `http://` links are upgraded (the hub only fetches https). */
function absolute(href: string, base: string): string {
  const url = new URL(href, base);
  if (url.protocol === 'http:' && /(^|\.)zeldadungeon\.net$/.test(url.hostname)) url.protocol = 'https:';
  return url.toString();
}

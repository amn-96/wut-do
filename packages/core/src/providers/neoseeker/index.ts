import { parseHtml, resolveUrl } from '../../html';
import { type FetchGuideOptions, type Game, type GuideContent, type GuidePage, type GuideProvider, type GuideRef, type HttpClient, ProviderError } from '../../types';
import { fetchDoc, fetchText } from '../shared';

const BASE = 'https://www.neoseeker.com';

/**
 * Selectors/endpoints verified against real pages (test/fixtures/neoseeker, captured 2026-10-19).
 * Fetching needs a real browser engine (Cloudflare): see docs/ARCHITECTURE.md.
 *
 * - Search: the site's own header search is JSONP, `/api_proxy/itemtitles/?keywords=&type_filter[0]=Game&callback=display_products`
 *   (found in mobile_core_guest.js). The page-level `/?q=` form is ignored server side. Through a browser fetcher the JSON arrives
 *   wrapped in a <pre> HTML document, so both shapes are handled.
 * - Games live at `/<slug>/`, guide list at `/<slug>/faqs/`, guides at `/<slug>/faqs/<id>-<name>.html`.
 * - Text guides are one page: `#faqtxt > pre` (inline <a> links around game names; textContent drops them). `#markupfaq` wraps
 *   every FAQ; HTML guides (e.g. Parasite Eve II 3065457) have no <pre>: `#markupfaq` = h1, site nav (dropped), author line, the
 *   author's `.toc` (links to `<a name>` anchors), `#faqtxt` body, `.copyright`. `.hidden_text` spans are spoilers.
 * - Neoseeker's own guides are MediaWiki walkthroughs at `/<slug>/walkthrough` (linked from the FAQ page nav as "Guide"). Their
 *   ordered TOC is `.wiki-toc ul` (`li.heading` = group, `li a` = page; several entries can point at one page via #anchors) and
 *   covers `walkthrough/`, `guides/` and `lists/` pages. Page body is `#wiki-content .mw-parser-output`. Fetched as one
 *   `pages` guide.
 */
export class NeoseekerProvider implements GuideProvider {
  readonly id = 'neoseeker' as const;
  readonly name = 'Neoseeker';
  /** `pageDelayMs`: pause between walkthrough pages (one guide can be 25+ requests). `retryDelaysMs`: backoff for a blocked page. */
  constructor(private http: HttpClient, private opts: { pageDelayMs?: number; retryDelaysMs?: number[] } = {}) {}

  async searchGames(query: string): Promise<Game[]> {
    const url = `${BASE}/api_proxy/itemtitles/?keywords=${encodeURIComponent(query)}&type_filter%5B0%5D=Game&callback=display_products`;
    const items = await this.parseSearch(await fetchText(this.http, this.id, url));
    const out: Game[] = [];
    for (const it of items) {
      // Games with a wiki walkthrough come back as `/<slug>/walkthrough`; the game is still `/<slug>/`.
      const slug = String(it.url ?? '').match(/neoseeker\.com\/([^/?#]+)\//)?.[1];
      if (!slug || !it.name) continue;
      out.push({ provider: this.id, id: slug, title: it.name, platform: (it.platforms ?? []).join(', ') || undefined, url: `${BASE}/${slug}/` });
    }
    return out;
  }

  /** Exposed for tests: JSONP/HTML-wrapped body -> result array. */
  async parseSearch(body: string): Promise<Array<{ name?: string; url?: string; platforms?: string[] }>> {
    let text = body.trim();
    if (text.startsWith('<')) text = (await parseHtml(text)).body?.textContent?.trim() ?? '';
    const open = text.indexOf('(');
    const close = text.lastIndexOf(')');
    if (open < 0 || close < open) throw new ProviderError(this.id, 'parse', 'search response is not JSONP');
    try {
      const data = JSON.parse(text.slice(open + 1, close));
      if (!Array.isArray(data)) throw new Error('not an array');
      return data;
    } catch (e) {
      throw new ProviderError(this.id, 'parse', `search JSON: ${(e as Error).message}`);
    }
  }

  async listGuides(game: Game): Promise<GuideRef[]> {
    const root = game.url.replace(/\/?$/, '/');
    let doc: Document;
    try {
      doc = await fetchDoc(this.http, this.id, `${root}faqs/`);
    } catch (e) {
      if (!(e instanceof ProviderError && e.status === 404)) throw e;
      // Newer games have no FAQ section, but usually have a wiki walkthrough.
      try {
        await fetchText(this.http, this.id, `${root}walkthrough`);
        return [this.walkthroughRef(game, root)];
      } catch (e2) {
        if (e2 instanceof ProviderError && e2.status === 404) return [];
        throw e2;
      }
    }
    const out = new Map<string, GuideRef>();
    if (doc.querySelector(`a[href="${root}walkthrough"]`)) out.set('walkthrough', this.walkthroughRef(game, root));
    const gallery = galleryImages(doc);
    let section = '';
    for (const tr of Array.from(doc.querySelectorAll('table.table-list tr'))) {
      if (tr.classList.contains('table-divider')) { section = tr.textContent?.trim() ?? ''; continue; }
      const img = tr.querySelector('a.image_faq');
      if (img) {
        const ref = this.imageRef(game, tr, img, gallery, section);
        if (ref && !out.has(ref.id)) out.set(ref.id, ref);
        continue;
      }
      const a = tr.querySelector('td a[href*="/faqs/"]');
      const href = a?.getAttribute('href') ?? '';
      const m = href.match(/\/faqs\/(\d+)-[^/#]+\.html$/);
      if (!a || !m || out.has(m[1]!)) continue;
      const cells = tr.querySelectorAll('td');
      out.set(m[1]!, {
        provider: this.id,
        id: m[1]!,
        gameId: game.id,
        title: a.textContent?.trim() ?? '',
        author: tr.querySelector('td.hidden-xs a')?.textContent?.trim() || cells[2]?.textContent?.trim() || undefined,
        platform: tr.querySelector('td small')?.textContent?.replace(/[()]/g, '').trim() || undefined,
        section: section || undefined,
        updated: cells[1]?.childNodes[0]?.textContent?.trim() || undefined,
        size: cells[3]?.textContent?.trim() || undefined,
        format: 'txt', // refined by fetchGuide: markup guides come back as html
        url: resolveUrl(href, BASE),
      });
    }
    return [...out.values()];
  }

  /**
   * Gallery row (map/chart): the link opens a lightbox (`#&gid=1&pid=<n>`), there is no page. The row's `id="r<id>"` is the image id;
   * the link's pid is not (it differs on some rows). The full-size URL comes from the page's PhotoSwipe item list (matched by
   * `elId`), falling back to the thumbnail URL minus `_thumb` (true for every row seen).
   */
  private imageRef(game: Game, tr: Element, a: Element, gallery: Map<string, string>, section: string): GuideRef | undefined {
    const rid = a.getAttribute('id')?.match(/^r(\d+)$/)?.[1];
    const thumb = a.querySelector('img')?.getAttribute('src');
    const url = (rid && gallery.get(rid)) || thumb?.replace(/_thumb(\.\w+)$/, '$1');
    if (!rid || !url) return undefined;
    const cells = tr.querySelectorAll('td');
    return {
      provider: this.id,
      id: `img-${rid}`, // gallery ids are a separate namespace from FAQ ids
      gameId: game.id,
      title: tr.querySelectorAll('td a')[1]?.textContent?.trim() || a.querySelector('img')?.getAttribute('alt') || `Image ${rid}`,
      author: cells[2]?.textContent?.trim() || undefined,
      section: section || undefined,
      updated: cells[1]?.childNodes[0]?.textContent?.trim() || undefined,
      size: cells[3]?.textContent?.trim() || undefined,
      format: 'image',
      url: resolveUrl(url, BASE),
    };
  }

  /** The game page shows the box as a small `.minipic` image (about 70px) in its header. */
  async fetchArtUrl(ref: GuideRef): Promise<string | undefined> {
    const doc = await fetchDoc(this.http, this.id, `${BASE}/${ref.gameId}/`);
    return doc.querySelector('.minipic img')?.getAttribute('src') ?? undefined;
  }

  private walkthroughRef(game: Game, root: string): GuideRef {
    // Id carries the slug: FAQ ids are site-global numbers, the walkthrough is one per game.
    return { provider: this.id, id: `${game.id}/walkthrough`, gameId: game.id, title: `${game.title} Walkthrough`, author: 'Neoseeker wiki', section: 'Neoseeker Walkthrough', format: 'html', url: `${root}walkthrough` };
  }

  async fetchGuide(ref: GuideRef, opts: FetchGuideOptions = {}): Promise<GuideContent> {
    if (ref.format === 'image') return { kind: 'image', images: [{ url: ref.url, title: ref.title }] }; // the image is the guide
    if (/\/walkthrough$/.test(ref.url)) return this.fetchWalkthrough(ref.url, opts);
    const doc = await fetchDoc(this.http, this.id, ref.url);
    const pre = doc.querySelector('#faqtxt pre');
    if (pre) return { kind: 'txt', text: pre.textContent ?? '' };
    const markup = doc.querySelector('#markupfaq');
    if (markup) {
      markup.querySelectorAll('#product-hub-nav').forEach((n) => n.remove());
      return { kind: 'html', html: cleanMarkup(markup, ref.url), baseUrl: ref.url };
    }
    throw new ProviderError(this.id, 'parse', 'no #faqtxt <pre> or #markupfaq found');
  }

  private async fetchWalkthrough(rootUrl: string, opts: FetchGuideOptions): Promise<GuideContent> {
    const rootDoc = await fetchDoc(this.http, this.id, rootUrl);
    const toc = parseWikiToc(rootDoc, rootUrl);
    if (!toc.length) throw new ProviderError(this.id, 'parse', 'walkthrough has no .wiki-toc');
    const pages: GuidePage[] = [];
    for (const [i, entry] of toc.entries()) {
      if (i > 0) await sleep(this.opts.pageDelayMs ?? 1500);
      const doc = entry.url === rootUrl ? rootDoc : await this.fetchPage(entry.url);
      const body = doc.querySelector('#wiki-content .mw-parser-output');
      if (!body) throw new ProviderError(this.id, 'parse', `no wiki body at ${entry.url}`);
      pages.push({ ...entry, html: cleanMarkup(body, entry.url) });
      opts.onProgress?.(i + 1, toc.length);
    }
    return { kind: 'pages', pages };
  }

  /** Cloudflare starts challenging partway through a long walkthrough; back off and retry rather than lose the whole download. */
  private async fetchPage(url: string): Promise<Document> {
    const backoff = this.opts.retryDelaysMs ?? [10_000, 30_000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await fetchDoc(this.http, this.id, url);
      } catch (e) {
        if (!(e instanceof ProviderError && e.code === 'blocked') || attempt >= backoff.length) throw e;
        await sleep(backoff[attempt]!);
      }
    }
  }
}

/** PhotoSwipe items in the FAQ page's inline script: `{ src: '<full url>', width, height, pid, elId: 'r<id>' }` -> row id to full URL. */
function galleryImages(doc: Document): Map<string, string> {
  const out = new Map<string, string>();
  const js = Array.from(doc.querySelectorAll('script'), (s) => s.textContent ?? '').join('\n');
  for (const m of js.matchAll(/src:\s*'([^']+)',[^}]*?elId:\s*'r(\d+)'/g)) {
    out.set(m[2]!, m[1]!);
  }
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ordered, de-duplicated wiki pages from the walkthrough nav. Exposed for tests. */
export function parseWikiToc(doc: Document, rootUrl: string): Array<Omit<GuidePage, 'html'>> {
  const slugRoot = rootUrl.replace(/walkthrough$/, '');
  const out = new Map<string, Omit<GuidePage, 'html'>>();
  let group: string | undefined;
  for (const li of Array.from(doc.querySelectorAll('.wiki-toc ul li'))) {
    if (li.classList.contains('heading')) { group = li.textContent?.trim() || undefined; continue; }
    const a = li.querySelector('a[href]');
    if (!a) continue;
    const url = resolveUrl(a.getAttribute('href')!, rootUrl).split('#')[0]!;
    if (!url.startsWith(slugRoot) || /Special:/.test(url) || out.has(url)) continue;
    // `title` is the wiki page name ("walkthrough/Alternate Game Modes"); link text can be an anchor label ("Sound Mode").
    const title = a.getAttribute('title')?.replace(/^.*\//, '').trim() || a.textContent?.trim() || url;
    out.set(url, { title: url === rootUrl ? 'Introduction' : title, url, group: url === rootUrl ? undefined : group });
  }
  return [...out.values()];
}

/** Strip ads, scripts, embeds and edit chrome from site markup; make links and images absolute so the HTML stands alone. */
function cleanMarkup(el: Element, base: string): string {
  el.querySelectorAll('script, style, iframe, noscript, form, [id^="div-gpt-ad"], .video-thumb, .section-vu, .prms_inc, .mw-editsection').forEach((n) => n.remove());
  el.querySelectorAll('.hidden_text').forEach((n) => n.setAttribute('class', 'gs-spoiler')); // reader's generic spoiler markup
  for (const img of Array.from(el.querySelectorAll('img'))) {
    const src = img.getAttribute('data-src') || img.getAttribute('src');
    if (src) img.setAttribute('src', resolveUrl(src, base));
    img.removeAttribute('srcset');
  }
  for (const a of Array.from(el.querySelectorAll('a[href]'))) {
    const href = a.getAttribute('href')!;
    if (!href.startsWith('#') && !/^(javascript|mailto):/i.test(href)) a.setAttribute('href', resolveUrl(href, base));
  }
  return el.innerHTML.replace(/<!--[\s\S]*?-->/g, '').trim();
}

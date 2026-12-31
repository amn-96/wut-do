# Architecture

Open work lives in `docs/ROADMAP.md`, endpoint details in `docs/BACKEND_API.md`, UI in `docs/DESIGN.md`, deploy steps in `README.md`. Raw measurements: `docs/findings/2026-12-cloudflare.md`.

## Layers

```
packages/core    TypeScript, zero platform deps. Providers, content layer, TXT reflow/TOC, AI client, RA client.
                 Talks to the network only through the HttpClient interface.
packages/server  The hub: Hono server, Chromium-backed proxy, AI passthrough, yt-dlp (not in the image). Disk cache of raw upstream responses (no DB), builds guide archives from that cache with core's parsers, API-key auth.
packages/web     React + Vite UI. Consumes core directly. Wrapped by Capacitor for Android (WebViewFetchPlugin, brightness plugin).
```

**Logic goes in core, never in web.** The UI is a thin shell so a port (Capacitor, Flutter, native) only redoes rendering. A port needs core's `HttpClient` on native HTTP
and the OpenAI-compatible AI calls; see BACKEND_API.md "Client contract for ports".

## Content flow
```
frontend
   |  talks only to
ContentService   core/src/content/service.ts   search / listGuides / getGuide, result TTL cache, offline library, backup
   |  GameStore (interface)                     one record per game: IndexedDB (web)
   |  GuideStore (interface)                    downloaded guide bodies: IndexedDB (web)
   |  GuideProvider (interface)
providers/<site>/   one folder per site: scraping + site-specific cleanup
   |  HttpClient (interface)                    device WebView fetcher, or ProxyHttpClient -> hub (see Fetching)
toViewDoc()      core/src/content/view.ts      GuideContent -> ViewDoc (text blocks + TOC, sandboxed html, or pages) for any UI
```
New site = new folder under `providers/` + one line in `createProviders` (core/src/index.ts).
Fetching a guide always saves it, so "cached" and "downloaded" are the same thing; the Library is the offline guide list.

**Multi-page guides** (`kind: 'pages'`) are stored as one guide. Reader modes (setting `pageMode`): Pages (contents grouped by TOC heading, prev/next) and Scroll
(`joinPages`: one document, jump-to menu tracks position). Links between pages of the guide (`findPage`) stay in the reader. Readers never infer structure (heading
conventions vary too much): navigation is only what the source states (wiki TOC, the author's TOC/anchors). Rendering-only adjustments: spoilers tap to reveal, inline colors authored
for white pages get lightness flipped for the dark theme (hue kept), dead images hidden. Site HTML renders in an iframe sandboxed without scripts; `allow-same-origin` lets the reader size
it to its content and intercept links. WebKit (Safari on the web app) only delivers the reader's listeners with `allow-scripts`, so there the frame's CSP (`script-src 'none'`) is what blocks scripts.

**Images.** Image guides (`kind: 'image'`: GameFAQs maps, Neoseeker gallery maps/charts) are one or more full-size images, fitted to width, tap for actual size. On save,
ContentService also saves every image the guide shows (`imageUrls`/`fetchAssets`, core/src/content/assets.ts) into `content.assets`, keyed by original URL, via `HttpClient.getBytes`
(best effort: failures, non-images, images over 8 MB and anything past 80 MB per guide stay remote). Readers swap in local URLs with `localizeImages`; blob URLs work inside the sandboxed frame
because it keeps the app's origin. GameFAQs map images live on the Cloudflare host, so they only work saved (via Chromium, `/proxy?bytes=1`).
After saving, `sizeImages` stamps each html `<img>` with its real `width`/`height` read from the file header (site values are often stale), so the frame reserves the right box. `HtmlFrame` holds such images in `data-src` and
sets `src` from a parent-side `IntersectionObserver` (1500 px margin) with `decoding="async"`: native `loading="lazy"` is ignored in the script-less sandboxed frame, so every image loaded at once before. Unsized images load as before.
**Lightbox** (`web/src/Lightbox.tsx`): tapping a figure (natural width 96 px or more, not inside a link) in an html guide opens it fit to the screen over the text; pinch (to 8x), double-tap (2.5x and back) and one-finger pan while zoomed;
tap outside the image, the close button or Android back closes. Hand-rolled on pointer events (about 100 lines, no dependency; the monorepo had no gesture library); gestures write only `transform` on the image, no layout and no React state.
Images of 320 px or less render `pixelated` (the pixel-art screenshots stay crisp zoomed).

**Library** (`groupLibrary`, core/src/content/game.ts): games with saved guides, pinned first, then most recently read. Filter matches game titles only; search inside content stays within
one guide. Re-download is per guide and replaces the saved copy only once the new one has fully arrived. Storage use is read from `navigator.storage.estimate` (secure contexts only, so absent over
plain-http LAN), `persist()` requested once, warning at 80%. `ContentService.storageUse` splits it by part; what the estimate counts beyond them (browser overhead, app files, not yet reclaimed space) is shown as Other. Its image size is `SavedGuide.imageBytes`, measured once for older guides. Nothing is ever deleted automatically. Bookmarks are reading positions labelled from the nearest author contents heading or page title.

**Reader state.** Position is saved per guide in its game record: source line for text guides, page plus fraction for site HTML, so it survives text size, rewrap and rotation. A-/A+ sit in
the reader bar; text guides scale from the size at which 80 columns fit, HTML guides change size in place (no frame reload, so find marks and position stay).

## Data model
One `GameRecord` per game (core/src/content/game.ts), keyed `<provider>:<gameId>`; small (no guide bodies), loaded whole, saved whole behind `GameStore`.
- Identity: `title`, `platform`, `sources` (provider + game id per site). Slots for later phases: `art` (`url` and/or saved `image`, `source`), `meta` (`year`), `achievements`. Art is described under Box art; the others are empty.
- `guides: SavedGuide[]`: `key` (`<provider>:<guide id>`), `ref`, `savedAt`, `bytes`, reading state (`lastReadAt`, `position`, `reflow`, `bookmarks`). Guide bodies (text/pages/images with saved assets)
  stay in `GuideStore` keyed by guide key, so the list never loads 400 KB bodies.
- `lastGuide` (resume target), `pinned`, `finished`. A record outlives its last guide (pin/finished/art are kept); the Library only lists games with saved guides.

Web persistence is IndexedDB db `wutdo` v3: `games`, `body`, `state`. `migrateLegacyData` (web/src/idbStore.ts; pure transform `gamesFromLegacy` in core) runs once at startup before the UI: it folds the old
`meta` store, `state/shelf` and localStorage `guide-shelf.position` / `guide-shelf.reflow` into game records, writing games and the `games-migrated` flag in one transaction. The old stores
and keys stay untouched as a rollback copy. Settings (including AI/RetroAchievements keys and the hub key) stay in localStorage and are never part of game data.

**Sync** (core/src/content/sync.ts, `GuideSync`): one package per guide on the hub, holding its `ReadingState`. Pinned and finished stay on the device.
- **Adding a field:** put it on `ReadingState` (`game.ts`) and give it a rule in `RULES`. That covers keep-progress, backups and sync. Devices send changed fields only, so an older app leaves fields it does not know alone. Raise `SYNC_VERSION` only for a breaking change: older apps then stop syncing that guide. Keep rebuildable data (embeddings) out.
- **Merge:** three-way against the package as last synced (the base). An entry the base had and one side lacks was deleted there. Place, rewrap and `lastReadAt` move together, from the side that changed or else the later `lastReadAt`.
- **Base invariant:** a guide that enters the library without its earlier reading state must drop its base (`GuideSync.forget`), or its missing bookmarks count as deleted and sync removes them everywhere.
- **When:** guide opened (waits at most 1.5 s), closed, downloaded; 10 s after the last scroll (place only, at most every 5 min); once when the app is backgrounded; Home shown or resumed (at most once a minute). No background timers and no retries; a failed sync waits for the next of these.
- Device records sit in IndexedDB `state` under `sync:<guide key>`, because raising the database version would lock an older app out of the library.

**Backup** (core/src/content/backup.ts): `exportGames(keys?)` -> one JSON file (`format: wutdo-backup`; `guide-shelf-backup` also accepted, `version: 1`) of whole games: records plus guide bodies, binary as `{"$b64": ...}`.
No settings or credentials by construction. `importBackup` merges (`mergeGame`), never drops: guides are unioned; for a guide on both sides the newer download supplies the copy, the more
recently read side supplies position/reflow/`lastReadAt`, bookmarks are unioned by id; `pinned`/`finished` kept if either side has them; `lastGuide` is the most recently read; title, platform, art,
meta, achievements stay as here unless empty. The file is built as one string, so export a very large library per game. Android: Capacitor Filesystem (cache) + Share for export (the WebView ignores
download links); import uses a plain file input, which the WebView hands to the system picker.

## Text guides
- Shown as authored: monospace, scaled so 80 columns fit the width at the default size (fits 4:3 and 16:9 handhelds); larger sizes wrap (pre-wrap, hanging indent under each line's own indentation)
  instead of scrolling sideways. "Rewrap" (`splitBlocks`, joins hard-wrapped prose) is opt-in per guide because it can misjudge tables; blocks it keeps as authored shrink so their widest line fits.
- **Contents = the author's own list** (`declaredToc`, core/src/text/toc.ts). Finds the declared "Table of Contents"/"Contents"/"Index", parses entries (numbering, levels by numbering style, Ctrl+F
  search codes like `[WK01]`/`CNTR`/`#1`), then locates each entry in the body: by search code, then a heading repeating the entry's number, then a standalone heading-shaped line; always after the previous
  entry. Unplaceable entries are shown disabled; guides with no declared list get no contents menu. A heuristic heading detector was removed: on real guides it returned ASCII art and bestiary lines.
  Measured on 14 real TXT guides (9 authors, 2000-2015; `test/fixtures/corpus`): 11 declare a list, 258/273 entries located (94.5%), spot-checked. Regression floor in `test/text.test.ts`.
- **Find** is literal and case-insensitive (`findMatches`) in every reader: TXT, HTML (text-node marks in the frame), multi-page (Pages counts per page and steps across pages; Scroll marks the joined document).

## Providers
Contract: `GuideProvider { searchGames, listGuides, fetchGuide }` in `core/src/types.ts`.

**GameFAQs** (`providers/gamefaqs`): search, list (section/size/date/badges), multi-chunk TXT guides, map image guides. Fetching is a plain GET, reliable once the host is warmed; a degraded page (no rows,
no "no results" notice) is retried once, then falls back to the grouped `/search`, then errors. HTML guides are not handled.
- Maps (`/map/<id>-slug` rows) are image guides (id `map/<id>`, unscored, so never "top picks"); the page has one `img#gf_map`, src `.../map/<id>?raw=1` on the Cloudflare host.
- Game search uses product search `/search_advanced?game=` (one row per platform, with year), not `/search`: `/search` groups platforms into one row per game and links a single product (Android for
  *Chrono Trigger*), so the SNES original (`/snes/563538`) never appeared and `&page=N` did not help. The site's order is popularity; `rankGames` (providers/gamefaqs/rank.ts) orders: exact normalized
  title, title starting with the query, title containing every query word, rest; exact matches by release year so the original platform comes first. Page 2 is not fetched.
- Guide ranking: the list exposes no rating or view count. `scoreGuide` uses badges (*Most Recommended*, *Highest Rated*, *FAQ of the Month*, derived from user votes), section (Full Game Guides over
  In-Depth, foreign language penalised), size (capped, a completeness proxy), recency, and a bonus when the guide's platform equals the chosen game's. Guide lists are per game, shared across platform products.
  `ContentService.listGuides` sorts by `score`; `topGuides(game, n=3)` returns the best n (empty for providers without scores). SNES *Chrono Trigger* top 3: 17035, 8268, 55027.

**Neoseeker** (`providers/neoseeker`): search uses the site's JSONP endpoint `/api_proxy/itemtitles/` (the `/?q=` form is ignored server side). A result `url` is `/<slug>/walkthrough` for games
with one; the game is still `/<slug>/`. List is `/<slug>/faqs/`. TXT guides are one page (`#faqtxt pre`). `#markupfaq` wraps every FAQ; HTML guides have no `<pre>` (e.g. *Parasite Eve II* 3065457,
800 KB): the author's `.toc` links `<a name>` anchors, then the `#faqtxt` body. Site nav is dropped and `.hidden_text` spoilers become generic `gs-spoiler`. `i.neoseeker.com/ffi/` images 404 at the
origin (dead upstream, not a hotlink block); the reader hides failed images.
- **Wiki walkthroughs** (Neoseeker's own guides, mostly newer games): MediaWiki at `/<slug>/walkthrough`, linked from the FAQ page nav ("Guide"); when `/faqs/` 404s the provider probes `/walkthrough`.
  The ordered TOC is `.wiki-toc ul` (`li.heading` groups; several entries can be #anchors into one page) and spans `walkthrough/`, `guides/` and `lists/` pages. Every page is fetched (1.5 s apart,
  blocked pages retried after 10 s / 30 s) into one `pages` guide, bodies from `#wiki-content .mw-parser-output` with ads/embeds/comments stripped and URLs made absolute. *Castlevania: Dawn of Sorrow*:
  26 pages, ~430 KB, ~1.5 min. Cloudflare 403'd the 24th page of a back-to-back second download, hence the retry.
- **Gallery rows** (maps/charts, `a.image_faq`, link `#&gid=1&pid=N`) are image guides with id `img-<row id>` (the `r<id>` element id; the link's pid differs on some rows). Full-size URL from the
  page's PhotoSwipe items (`src` + `elId`), else the thumbnail minus `_thumb`. The same image is sometimes listed twice (88 rows, 82 images for Chrono Trigger).
- The plain (non-Chromium) fetch of gallery images on `faqs.neoseeker.com` returns 403 from Neoseeker's own error page; see ROADMAP.

**Zelda Dungeon** (`providers/zeldadungeon`): WordPress, Zelda only, behind Cloudflare (the hub's Chromium passes from a residential IP; images go through it with `bytes=1`). No search endpoint, so games are the
homepage `#menu-games` entries (`/<game>-walkthrough/`, interactive maps dropped; 19 games) and `searchGames` filters them (titles omit "The Legend of Zelda", so "zelda" lists all).
- A game page lists its chapters in the first `ul` of links one level below it. Those are the walkthrough: one `pages` guide (Introduction plus one page per chapter, 0.5 s apart, 2026-12 download-speed measurements: no challenges at that rate, blocked pages retried), id = the game slug.
  Other one-level links on the page (BotW: shrines, side quests, korok seeds, DLC, dragon/star-fragment farming) are listed as separate single-page `html` guides. Such a sub-guide index is itself downloaded as a multi-page guide (#15): its own text up to the first heading or list, then one chapter per page one level below it, collected from every list on the index (BotW shrine list: ~117 pages grouped by region; links that leave it, such as `/wiki/` shrines, are not chapters). A sub-guide with fewer than two such pages stays one page. The walkthrough ref carries `primary: true`; Add Game queues a picked game's primary guide at once (unless saved) and still lists the rest (#2). Art is the page's `og:image` (a wide banner, cropped by the 4:3 tile).
- Body is `.content.page-content` (nav, sidebar, ads, comments and the ld+json script sit outside or are dropped). Kept: headings, lists, tables, the per-step `.summary` card (progress hearts, items, characters), tip and optional boxes, and
  the screenshot grids (`.scrn > .outwrap > img`). Dropped: scripts, iframes (YouTube), inline handlers, site colours (colour attributes, `style` declarations that paint; layout ones stay), empty `<p>`s (the site spaces with them) and the chapter list repeated above and below every chapter (the chapter's own step list stays).
  The site's walkthrough CSS is re-expressed in `style.ts` with colours mixed from the reader's text and background, and is applied at display time: `ZeldaDungeonProvider.view` sets `ViewDoc.css` (`ContentService.view`, used by the app to open a guide) and `HtmlFrame` injects it, because the reader frame loads no site CSS. Stored HTML carries no `<style>`, so CSS fixes reach saved guides; `view` also drops the leading `<style>` that guides saved before this change still carry. Checked on Paper, Grey and OLED: text on every card is at least 4.5:1 (the dim labels on the card use `--zd-dim`, 80% of the text colour, since `--reader-dim` on the Grey card is 4.4:1).
- Images are same-host (`www.zeldadungeon.net`: `/ZeldaNN/Walkthrough/..`, `/wp-content/uploads/..`, `/GuidePics/` icons written as `http://`, which the hub refuses, so URLs are upgraded to https). Image links to a full-size copy are unwrapped and
  the shown size is saved. A chapter has about 50 (ALttP, 256x224 PNG, ~5 KB) to 80 (BotW, 640x363 JPEG, ~20 KB) screenshots; ALttP is ~650 images, BotW ~1,200.
- Newer games (Tears of the Kingdom `/tears-of-the-kingdom-walkthrough/`, Echoes of Wisdom `/echoes-of-wisdom-walkthrough-guide/`) keep the game page on WordPress but list their chapters as MediaWiki pages `/wiki/Walkthrough:<name>` (Echoes of Wisdom: 15 chapters; Tears of the Kingdom: the four temples). Those are the chapters of the same `pages` guide. A wiki page's body is `#mw-content-text` (mobile skin: `mf-section` blocks, images are `.lazy-image-placeholder[data-mw-src]` beside a `<noscript>`); `cleanPage` also drops the edit links, TOC, navbox and the `.infobox` that repeats the chapter list, turns the placeholders into `<img>` and unwraps `a.mw-file-description`. `style.ts` lays the `.gallery` out as a grid. Some wiki pages answer 403 from the hub even when others pass (TotK Wind Temple, 2026-12-16).
- Not covered: the other `/wiki/` pages (shrines, quests, "More Info" galleries) are not listed as guides; only the `Walkthrough:` chapters are.
  Videos are dropped. Interactive maps are not listed.
**Steam** (`providers/steam`): Steam Community guides, plain HTTP, no login or key. A game's id is its Steam app id.
- `searchGames` uses `/actions/SearchApps/<name>` and puts exact titles first. When RomM knows the app id (`KnownIds.steam`; RomM only looks it up for PC platforms) that game is returned without a search.
- The list is the first page (30) of top rated English guides; the star rating is the score. Titles that announce a video or an interactive map are left out. Any other guide that is only a link fails at download with a message, since the list does not show what a guide holds.
- A guide is one page; its `.subSection`s become `pages`. *Hollow Knight* 3005043947: 36 sections, 207 images, 11 MB, 23 s through an empty hub cache.
- Mature games list no guides without the `wants_mature_content` cookie, so the device client and the hub send it (`SITE_COOKIES` in `http.ts`). Guide pages answer 429 to `accept-encoding: identity`, so the hub sends no such header.
- Art is the app's `library_600x900.jpg` on Steam's CDN; some apps have none.
**Bulbapedia** (`providers/bulbapedia`): Pokémon walkthroughs (MediaWiki `Walkthrough:` namespace) through `api.php`. Text is CC BY-NC-SA 2.5.
- The host is behind Cloudflare too, but the other way round: a browser User-Agent from a non-browser client is challenged (403), one that says what it is passes. `SITE_AGENTS` (`http.ts`) sends it from the device, the hub and `FetchHttpClient`.
- Games are the namespace's pages without a `/` (`list=allpages`, redirects left out); search filters them in the app. A game's guide is its contents table's subpages in order (DLC under its own name), grouped by the table's heading rows. A game without chapters is one `html` page.
- robots.txt asks for a 5 s Crawl-delay: chapters and list batches are paced so (a 34-part game takes about 3 minutes before images). Images (`archives.bulbagarden.net`) are fetched like any guide's.
- Trainer, item and wild Pokémon tables and party cards are rebuilt at parse time (`restyle.ts`), so guides saved before a change keep their old markup until re-downloaded. `BULBA_CSS` styles them, and replaces the site's own `<style>` blocks and inline colours for everything else. Type colours: `docs/DESIGN.md` 3.3.1.

**RetroAchievements**: `API_GetGameInfoAndUserProgress` / `API_GetGameList` with the user key.
**YouTube**: hub `/media/resolve` via yt-dlp; not in the image and not wired in the client.
**AI**: see `docs/AI_FEATURES.md`.

## Fetching
The request flow (hub, device fallback, challenge prompt, skipped pages and their retry) is in `docs/SCRAPING.md`.

GameFAQs, Neoseeker and Zelda Dungeon sit behind a Cloudflare managed challenge. Verified findings (tables in `docs/findings/2026-12-cloudflare.md`):
- `curl` / Node `fetch` get 403. Headless Chromium with the default `HeadlessChrome` UA sticks on "Just a moment"; a normal mobile UA with `AutomationControlled` off passes in ~3-6 s.
- A `cf_clearance` cookie copied from a passing browser into `curl` (same UA) still 403s: it is bound to the browser's TLS fingerprint. So the downloader must be a real browser engine.
  A browser session keeps its clearance, so pages 2..N cost one plain navigation each.
- Rate: ~30 requests in a few minutes re-triggered challenges everywhere. Serialize per host, add delays, cache aggressively.
- Behaviours of the shared `BrowserFetcher` (below): warm each host once via its homepage (cold deep links get challenged or served degraded pages, e.g. GameFAQs GET search returns the
  empty "popular games" page); send the previous same-site page as `Referer`; re-request after a challenge (the redirect can drop the query string); treat titles "Just a moment", "Attention Required" and
  "Security check" (Neoseeker) as challenges.
- IP reputation matters per site. From a datacenter IP (RackNerd VPS) GameFAQs passes but Neoseeker gets an interactive Turnstile challenge that never clears (not a fetcher bug: UA and resource loading made
  no difference). From a residential IP both pass; the first Neoseeker request of a cold Chromium waits ~20 s, then 1-2 s per page. Re-test after any change of provider or IP.
  Not tried, by design: challenge-solving services or anything beyond a normal browser.

`HttpClient` has two real implementations with the same core code on top, combined by `FallbackHttpClient` (core/src/http.ts: primary first; on a throw, 403 or 5xx, retry on the hub if a Server URL is set).
Both Cloudflare paths run the same rules: `BrowserFetcher` in `core/src/browser.ts` owns the host list (`BROWSER_HOSTS`), homepage warm-up, Referer chaining, challenge-title polling and re-request, the
user prompt, same-origin in-page `fetch()` for pages and images once a host is warmed (a challenged answer falls back to a navigation), main-frame load errors as failures, and a per-host lane: pages run
alone with an 800 ms gap, images skip the gap and run up to `imageConcurrency` at once, and nothing navigates while another load on that host is in flight. A `429` or a block (`403`) pauses that host for 2 s, doubling per consecutive one up to 60 s (the site's `Retry-After` wins); a `429` is retried twice after the pause, a `403` is returned at once so the fallback can take it, and any success resets the pause. Platforms only implement `BrowserDriver`:
`open(host)` a view bound to one host (every request to another host except `challenges.cloudflare.com` is blocked), `navigate`, `evaluate`, and optionally `prompt` show/hide.
1. **Device** (`WebViewFetchPlugin.java` + `web/src/deviceHttp.ts`): one hidden full-size WebView per host (alpha 0, so it renders) sharing the `CookieManager` jar; the overlay with a Cancel bar is
   the `prompt` (raised after 15 s of challenge, 120 s limit). Images one at a time per host. Non-Cloudflare hosts (image CDNs) use `CapacitorHttp`.
2. **Hub** (`ProxyHttpClient` -> `/api/v1/proxy`, `server/src/browser.ts`): Playwright/Chromium, one kept-open page per host, which also skips page images, media and fonts. No `prompt`, so a challenge
   that does not clear itself in 15 s is a 403. Images up to `BROWSER_IMAGE_CONCURRENCY` (4) at once; a page per image cost ~65 ms each, in-page about 8-11 ms effective. Numbers:
   `docs/findings/2026-12-download-speed.md`. Chromium closing (idle or disconnect) calls `BrowserFetcher.reset()` so hosts are warmed again.

| | Device WebView | Hub Chromium |
|---|---|---|
| Passes Cloudflare | yes on the Duo (short sessions; no fingerprint blocking seen) | yes from a residential IP |
| Stability | WebView 133 crash mitigated (below); full guide downloads clean on the Duo | stable |
| Privacy | queries go straight to the source | hub sees queries (self-hosted) |
| Ops | none | Chromium + 768-1536 MB on host |
| yt-dlp | impractical | works (if installed) |

**Device WebView crash (diagnosed, mitigated).** The Duo's system WebView (AOSP `com.android.webview` 133) aborts the whole app process (`FATAL partition_alloc_support.cc: Detected dangling raw_ptr in unretained` on
`Chrome_IOThread`, SIGTRAP; a dangling-pointer check that is fatal in this build) when a top-level navigation is cancelled or replaced while requests are in flight. `tools/webview-harness` reproduces it with no
Cloudflare involved: interrupting loadUrl on a local page with images/XHR crashes within 3-45 s (tens to ~250 navigations) in most runs, also with `stopLoading()`, `about:blank` in between, or a fresh WebView each time; waiting for
`onPageFinished` first never crashed in ~1,700 loads, including pages that leave requests in flight. On real sites, navigating away from a loaded ad-heavy page crashed about every other mixed-host run. So the fetcher keeps one
view per host and, once a host is warmed, reads further pages with a same-origin `fetch()` from the cleared page (no navigation; 0.2-0.5 s per page instead of 0.5-1 s, GameFAQs/Neoseeker/Zelda Dungeon alike). A challenge
or a cold start still navigates. Ad frames refreshing themselves also cancel loads, so each view only loads its own host. Native HTTP with the WebView's `cf_clearance` cookie and UA was tried and gets 403 on GameFAQs and Zelda Dungeon (TLS fingerprint bound), so it is not an option. Details:
`docs/findings/2026-12-cloudflare.md`. "Server only" remains a fallback, not a requirement.

YouTube offline download uses yt-dlp on the hub, or on device via `youtubedl-android` (~30-60 MB APK) if standalone matters. Streaming can use the embedded player with no yt-dlp.

## Pokédex (`core/src/pokedex`)
See [POKEDEX.md](POKEDEX.md) for how it behaves. Data is PokeAPI's CSVs (BSD-3) at a pinned commit (`POKEAPI_COMMIT`). `buildPokedex` is pure and turns the CSVs into a `DexPack`; the builder on the `pokedex-data` branch adds each species' sprite as a data URL and writes the pack the web app imports as an asset (so the APK holds it and the `/app` service worker precaches it). It is read into memory when the Pokédex is first opened and never stored. Movesets are lists of move ids in one pool (`learnsets`), shared by every form and game with the same list.
`query.ts` resolves a pack for one game:
- **Past values:** a `*_past` row holds up to and including its generation. Gen 1 shows the single Special stat.
- **Existence:** a species or form exists from the version group its form was introduced in (Let's Go, BDSP and Legends: Arceus are also limited by species; `FORM_GAMES` lists the forms later games dropped).
- **Evolutions:** PokeAPI tags a method with the version group that introduced or changed it. A game gets the latest default method at or before it plus its own rows (ORAS Milotic: trade and beauty); with no default yet, the latest rows. Legends, Let's Go and BDSP rows apply only to their own game, unless nothing else explains the evolution, which is then labelled with that game.
- The data says 160 friendship for every generation; 220 before Gen 8 is applied here.
- **Corrections:** where PokeAPI is wrong, `patches.yaml` adds, removes or replaces an evolution method, or removes an ability, per game, with the reason and Bulbapedia source. `npm run dex-patches` regenerates `patches.ts` (the app has no YAML parser), and `query.ts` applies it, so a stored pack needs no rebuild. The tests fail on a patch the data no longer needs, and on a `POKEAPI_COMMIT` bump until the CSV excerpt is cut again.
`core/test/pokedex-csv/` is an excerpt of the CSVs for the tests.

## Box art

`ContentService` takes art sources (find + its own HTTP client), tried in this order by `ensureArt`: RomM (`coverArt`, saved as `source: 'cover'`), libretro-thumbnails
(`libretroArt`, `source: 'libretro'`), RetroAchievements (`fallbackArt`), then the guide site's own. RomM art is never replaced; libretro art replaces anything but RomM's,
including art already in the library. Home runs `ensureArt` once per game per session, one at a time, with a spinner on the tile. Covers of hub guides that are not saved come from RomM only. Art is kept as one WebP at most 512 px high (`shrinkArt`, ~40 KB against ~400 KB fetched);
art saved full size by an older version is converted the next time home shows it.
Safari cannot write WebP from a canvas, so there covers are JPEG and platform logos PNG. Those covers are saved, as is the hub's last archive list, so "Available on the Hub" shows before the hub answers and, greyed, while it cannot be reached.
The list is kept as the hub sent it and filtered by `PARSER_STAMPS` when read. In the RomM browser, platform logos, collection covers and game covers are saved (`cachedImage`, one per row)
as they come into view, as 88 px WebP: RomM's small covers are ~96 KB PNGs, about 4 KB once shrunk.

**libretro-thumbnails** (`core/src/content/boxart.ts`) needs no key and no hub. The app ships one index of boxart file names per platform (`web/src/boxart-index/<RomM slug>.json`,
about 1.9 MB, 520 KB gzipped), each a chunk loaded only when a game on that platform is looked up; the PWA's service worker does not precache them. Images come from
`raw.githubusercontent.com` on demand (the web app through the hub). Switch and PC have no index, and a game without a platform (Zelda Dungeon) is not looked up.
- Matching: both sides go through `plainTitle`, then a MiniSearch AND query, typo-tolerant only in words of 6+ letters. A hit must contain exactly the query's numbers,
  so a sequel never matches another. An exact title wins, then a release outside Japan, then the shortest title. `ALIASES` holds titles filed under another name.
- The index keeps one file per title (USA, then World, then Europe), without betas, demos, hacks, unlicensed releases or anything in [brackets].
- **Regenerate** with `npm run boxart-index` (git and network, under a minute) and commit the files. It lists each repo with a blobless clone, not the GitHub API
  (60 requests an hour), and resolves symlinks: a title that exists only as one is stored as `[title, file]`. A new system is a row in `LIBRETRO_REPOS`.

## RomM (`core/src/providers/romm`)
Not a guide site: `RommClient` browses a user's RomM server (platforms, regular + smart collections, paged roms) and matches a home game by name for
cover art. The app calls RomM directly with native HTTP (`web/src/romm.ts`, CapacitorHttp; RomM sends no CORS headers, so a plain browser build cannot
call its API) with the token set on the device or copied from the hub at pairing. The web app goes through the hub, which adds its own token (`hubRommClient`). Covers under `/assets/romm/resources` are public.
- Auth: a pasted API key, or a pairing code from RomM's own Settings > Client API Tokens > Pair device dialog (`POST /api/client-tokens/exchange`,
  anonymous, code single-use for 60 s, 5 tries per minute per IP). The token keeps the scopes picked in that dialog; the app needs `roms.read`,
  `platforms.read`, `collections.read`. RomM's device flow (`/api/auth/device/init`) is not used: its approve page drops the return path when login is OIDC.
  Stored in settings (localStorage), not in backups.
- Art: the `coverArt` source (see Box art). Match: RomM search for the title, then the shortest RomM name containing the
  whole normalized title (RomM's search is unranked and also hits alternative names), else its first hit.
- Browser (`web/src/RommBrowser.tsx`): Platforms / Collections, then games; picking one asks which source to search, then opens Add Game with that search run.
- Add Game (`web/src/Search.tsx`): with RomM connected there is no source picker. A typed search always goes to the RomM library first; tapping a
  game asks which guide site to search (`SourceSheet`), then runs that site's search with the RomM name, ranking results on the game's platform first
  and marking ones the library holds ("In Library"). A title the library does not have goes straight to
  the `SourceSheet`; below library results, "Search guide sites" opens it for the typed title.
  The next typed search goes back to RomM. Without RomM, a Source dropdown picks the site before
  searching; RomM is never offered as a source itself.

## Hub (`packages/server`, Docker app `wutdo-hub`)
Debian trixie-slim + Node 24 + apt Chromium (~370 MB compressed, 1.38 GB unpacked). Deploy: README "Hub"; API, auth and env: BACKEND_API.md.
- **Debian, not Alpine.** Alpine was not smaller (448 MB / 1.58 GB with `chromium` and `font-noto`), and with the Chromium sandbox on its renderer is killed by seccomp-bpf (`pwritev2`, which musl issues), forcing
  `--no-sandbox`. Not the Playwright image: it bundles three browsers plus the toolchain; the hub needs one Chromium driven over CDP by `playwright-core`.
- **Chromium sandbox kept.** Docker's default seccomp profile blocks the user-namespace syscalls Chromium needs. Compose uses Playwright's `seccomp-chromium.json` (Docker's default plus `clone`/`unshare`/`setns`)
  and adds back only `SYS_CHROOT` (the namespace sandbox's `chroot("/proc/self/fdinfo/")` fails without it). All other capabilities dropped, uid 1000, read-only root filesystem, `/tmp` tmpfs. Playwright
  adds `--no-sandbox` itself unless launched with `chromiumSandbox: true` (`CHROMIUM_SANDBOX`, default on). The host needs unprivileged user namespaces (Debian 13: on).
- **yt-dlp left out** (~35 MB standalone binary; nothing in the app uses `/media/resolve` yet): it answers `501`.
- Chromium starts on the first browser fetch and closes after 120 s idle (cookies kept in memory, so a cleared challenge survives). Idle hub ~100 MB; during fetches 300-620 MB, peak 713 MB on a cold
  Neoseeker challenge, up to 1.5 cores. Pages load no images, media or fonts, and main-frame navigations are limited to the allowlist.

**Security model** (details in BACKEND_API.md): Bearer API key on every endpoint except `GET /healthz`; keys hashed and compared in constant time, rotation by listing several; token-bucket rate limits per key
and per IP plus a failed-auth throttle; `/proxy` only fetches https allowlisted hosts, plain fetches connect only to public addresses (SSRF, DNS rebinding) and re-check the allowlist on each of at most 3
redirects; `/ai/chat` only to exact `AI_ALLOW_BASE_URLS`; logs never contain headers or bodies; unauthenticated requests 401, loopback and off-list URLs 403.

**Deployment decision (2026-12-14): the hub runs on a home server, published through Pangolin** (VPS edge, WireGuard tunnel via Newt). Inbound requests arrive through the VPS; outbound fetches
leave from the home connection, which is what Cloudflare scores (a VPS-hosted hub cannot pass Neoseeker). Pangolin resource auth is off (the app cannot pass an SSO page), so the hub key is the only gate.
Memory cap 1536 MB (`HUB_MEM`; the 768 MB default leaves too little headroom for a cold Neoseeker challenge; `memswap_limit` follows it). Pangolin health checks must use `GET /healthz` over http: the hub
returns 404 on `/`, which marks the target unhealthy (503).

## Platform choice
Capacitor over React Native: the heavy parts are HTML rendering (a WebView either way), text layout and I/O-bound scraping, so RN would not help, while Capacitor lets the web prototype be the app with native
plugins for HTTP, filesystem, browser (external links), brightness and (planned) Keystore and controller input. A Flutter port is under consideration after the UI discipline phase (ROADMAP phase 6); HTML guides and Cloudflare
fetching need a WebView in any framework.

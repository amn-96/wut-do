# Architecture

## Layers

```
packages/core    TypeScript, zero platform deps. Providers, TXT reflow/TOC, AI client, RA client.
                 Talks to the network only through the HttpClient interface.
packages/server  Optional Hono server. CORS proxy (dev), yt-dlp, AI passthrough. Stateless, no DB, no auth.
packages/web     React + Vite UI. Consumes core directly. Wrapped by Capacitor for Android.
```

Rule: **logic goes in core, never in web.** The UI is a thin shell so porting (Capacitor, React Native, native Kotlin
rewrite) only re-does rendering. `docs/BACKEND_API.md` specifies the server for anyone porting a client.

## Fetching: Cloudflare forces a real browser engine (probed 2026-10-01)

GameFAQs, Neoseeker and Zelda Dungeon sit behind a Cloudflare managed challenge. Findings, all from this home server (residential IP):

| Client | Result |
|---|---|
| `curl` / Node `fetch` | 403 always |
| Headless Chromium, default UA (`HeadlessChrome`) | stuck on "Just a moment" |
| Headless Chromium, normal mobile UA + `AutomationControlled` off | passes in ~3-6s (all three sites) |
| `cf_clearance` cookie copied from a passing browser into `curl` (same UA) | **still 403** (bound to the browser's TLS fingerprint) |

So "download raw HTML and parse" works only if the downloader is a real browser. Multi-page is fine: a browser session keeps its
clearance cookie, so page 2..N cost one plain navigation each. Further observations that shaped `server/src/browser.ts`:
- Warm each host once by loading its homepage before deep URLs (cold deep-links get challenged or served degraded pages).
- Send the previous same-site page as `Referer`; a direct hit on a guide page was challenged, the same page reached from the list passed.
- Challenge redirect can drop the original query string; re-request after clearing.
- Repeated fast requests re-trigger challenges (~30 requests in a few minutes got everything challenged). Serialize per host, add delays, cache aggressively.
- GameFAQs search via GET returned the empty "popular games" page on cold sessions; with the homepage warm-up it was reliable in repeated cold and warm runs (2026-10-19).
- Neoseeker's challenge page is titled "Security check" (not "Just a moment"); both are treated as challenges.

`HttpClient` therefore has two real implementations, same core code on top:
1. **Server `BrowserFetcher`** (built): Playwright/Chromium on the server, behind `/api/v1/proxy`. Used by the web prototype.
2. **Device WebView fetcher** (built, `WebViewFetchPlugin.java` + `web/src/deviceHttp.ts`; **verified on the Retroid Pocket Duo 2026-12-14, with a crash problem**): one hidden WebView
   (behind the app's own WebView, alpha 0, full size so it renders) with the shared `CookieManager` jar. It mirrors `browser.ts`: homepage warm-up, Referer chaining,
   challenge-title polling, re-request after a challenge, 800 ms per-host gap. After 15 s of challenge the WebView is raised with a Cancel bar for the user (written, not yet
   seen to work: the one interactive case in testing was unattended and timed out as 403). Images on Cloudflare hosts use `fetch()` inside the cleared page and return base64.
   Other hosts (image CDNs) use `CapacitorHttp` with the normal UA. `FallbackHttpClient` (core) retries on the server on a throw, 403 or 5xx.

Device findings (Duo, Android 16, system WebView 133.0.6943.137, residential IP):
- Cloudflare passes: GameFAQs search, FAQ list, TXT guide and map image loaded in 0.6-2 s with no challenge shown; Neoseeker's homepage cleared its challenge by itself in 8.7 s
  (no interaction); Neoseeker search, FAQ list and TXT guide then ran in 0.5-1 s per request. No fingerprint blocking was seen.
- Fingerprint (echo server on the LAN): UA `Mozilla/5.0 (Linux; Android 16; <device> Build/...) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.6943.137 Mobile Safari/537.36`
  (the `; wv` and `Version/4.0` tokens removed); no `X-Requested-With` header (allow-list set empty); no `sec-ch-ua` over plain http (not checked over https).
- One mid-walkthrough request (a 9-page wiki walk) was challenged and not cleared in 15 s + 120 s unattended.
- **Problem: the Duo's system WebView (an AOSP build, `com.android.webview`) aborts the whole app process** with `FATAL partition_alloc_support.cc: Detected dangling raw_ptr in
  unretained` on `Chrome_IOThread` after a handful of consecutive page loads in the hidden WebView (4th to 10th page of a Neoseeker wiki walkthrough; reproduced 6 times, also with
  the main WebView idle, no DevTools attached, images blocked, cache disabled, or about:blank between loads). A single page load is fine. This kills the app, so the server fallback
  cannot help. Not fixed. Options to investigate: run the fetch WebView in a separate Android process (a crash then only drops the fetcher), a different WebView provider (Chrome/
  Trichrome if installable on the device), or the server hub for long multi-page downloads.

| Concern | Device WebView | Server Chromium |
|---|---|---|
| Passes Cloudflare | yes on the Duo (verified for short sessions) | yes (verified, with care) |
| Stability | crashes the app after several consecutive page loads (see above) | stable |
| Privacy | queries go straight to source | server sees queries; fine for a self-hosted, LAN-only box |
| Ops | none | Chromium + RAM on host |
| yt-dlp | impractical (Python) | works |

YouTube offline download uses yt-dlp: on the server (built), or on device via `youtubedl-android` (bundled Python + ffmpeg, ~30-60MB APK, self-updating yt-dlp) if standalone matters. Streaming can use the embedded player or hand off to the YouTube app with no yt-dlp. The server is now the hardened "hub" (API keys, see below), so it can sit behind a reverse proxy.

## Hub: the server as a self-hosted Docker app (built 2026-12-14)

`packages/server` runs as `guide-shelf-hub` (Debian trixie-slim + Node 24 + apt Chromium, ~370 MB compressed, 1.38 GB unpacked; deploy steps in the README, API in `docs/BACKEND_API.md`).
Choices and what they were based on:
- **Debian, not Alpine.** Alpine was not smaller anyway (448 MB compressed / 1.58 GB unpacked vs 370 MB / 1.38 GB with `chromium` and `font-noto`), and with the Chromium sandbox on its renderer is killed by Chromium's own seccomp-bpf
  policy (`seccomp-bpf failure in syscall nr=0x148`, i.e. `pwritev2`, which musl issues). Alpine would force `--no-sandbox`. Debian's glibc build runs sandboxed.
- **Sandbox kept.** Docker's default seccomp profile blocks the user-namespace syscalls Chromium needs ("failed to move to new namespace"). The compose file uses Playwright's published profile
  (`seccomp-chromium.json`: Docker's default plus `clone`/`unshare`/`setns`) and adds back only `SYS_CHROOT` (Docker's profile gates `chroot` on that capability; without it the namespace sandbox's
  `chroot("/proc/self/fdinfo/")` fails). All other capabilities are dropped; the process is uid 1000 on a read-only root filesystem with `/tmp` as tmpfs. Playwright adds `--no-sandbox` itself unless
  launched with `chromiumSandbox: true`, which is what `CHROMIUM_SANDBOX` (default on) controls. The host needs unprivileged user namespaces (Debian 13: on).
- **Not the Playwright image.** It bundles Chromium, Firefox and WebKit and the Node/TS toolchain; the hub needs one Chromium driven over CDP by `playwright-core` (not pulled for a size comparison here).
- **yt-dlp left out** of the image (the standalone binary is ~35 MB and nothing in the app uses `/media/resolve` yet). It answers `501` until added.
- Chromium starts on the first browser fetch and closes after 120 s idle (cookies kept in memory, so a cleared challenge survives the restart). Idle hub: ~100 MB; during fetches 300-620 MB and up to 1.5 cores.
  Images, media and fonts are not loaded in pages, and main-frame navigations are limited to the allowlist.

### Cloudflare from a datacenter IP (RackNerd VPS, Debian 13, 2026-12-14)
Same code and settings as the residential-IP findings above; mobile Chrome UA, Chromium 159, headless, 8 s between requests, cold start (homepage warm-up on the first request per host).

| Request through `/proxy` | Result |
|---|---|
| GameFAQs search (`search_advanced`) | 200, 7.5-7.9 s (includes homepage warm-up and challenge clearing) |
| GameFAQs FAQ list / TXT guide (497 KB) | 200, 3.2-3.4 s / 3.7-4.5 s |
| GameFAQs map image (`?raw=1`) | 200 `image/png`, 153 KB, 1.2-1.3 s |
| Neoseeker search (JSONP), FAQ list, guide, wiki walkthrough index and page | **403, "Just a moment..." never cleared** (42 s each: 20 s homepage wait + 20 s page wait) |
| Plain fetch of an allowlisted image host (`media.retroachievements.org`, `cdn.staticneo.com`) | 200 / 404 (real answer), ~0.2 s |

Neoseeker on the same box, probed directly in the container for 60 s: the response to the first request is `403` with `cf-mitigated: challenge`, the page title goes "Security check | Neoseeker" then
"Just a moment...", a `challenges.cloudflare.com` frame loads, and the page text says "If prompted, please complete the verification below". Nothing clears on its own. A consistent desktop Linux
Chrome UA instead of the mobile one made no difference, and neither did loading images and fonts. So this is IP reputation of the datacenter range plus an interactive (Turnstile) challenge, not a
bug in the fetcher. GameFAQs does not challenge that IP at all. Not tried, by design: challenge-solving services or anything beyond a normal browser.

Consequences: GameFAQs works from a VPS hub. For Neoseeker the hub needs a residential egress (a hub on the home server, below, or a VPS routing that traffic through a home exit), or the on-device fetcher
(which cleared it on the Duo) as primary. This is a per-site, per-IP property; re-test after any change of VPS provider or IP.

### Cloudflare from a residential IP (home server, Ubuntu 24.04, Docker 29, 2026-12-14)
Same image, compose file and 8 s pacing, cold start, requests sent over the LAN to the hub's key-protected port (as a reverse proxy would).

| Request through `/proxy` | VPS | Home |
|---|---|---|
| GameFAQs search / FAQ list / TXT guide (497 KB) | 200, 7.5 s / 3.3 s / 4 s | 200, 1.9 s / 0.6 s / 0.8 s |
| GameFAQs map image (`.../map/7704?raw=1`, `bytes=1`) | 200, 153 KB, 1.2 s | 200 `image/png`, 153 KB, 0.6 s |
| Neoseeker search (JSONP) | 403, never cleared (42 s) | 200, 20.5 s (challenge cleared) |
| Neoseeker FAQ list | 403 | 200, 21.1 s (waited again) |
| Neoseeker TXT guide / HTML guide (830 KB) | 403 | 200, 1.0 s / 1.9 s |
| Neoseeker wiki walkthrough index / page | 403 | 200, 1.1 s / 1.7 s |
| Neoseeker gallery image (`faqs.neoseeker.com/Games/DS/*.gif`, `bytes=1`) | not tested | **403** `Neoseeker - Error 403 : Access Denied` in 0.4 s |

- Neoseeker passes from the residential IP: the first Neoseeker request of a cold Chromium waits out the Turnstile check (~20 s, `cf-mitigated` never reaches the client because the page is returned after clearing); once cleared, pages take 1-2 s.
  The search and FAQ list both took ~20 s, so the cleared cookie did not avoid the second wait; later requests did not wait. This confirms the VPS failure is the datacenter IP, not the fetcher.
- The gallery image 403 comes from Neoseeker's own error page (not Cloudflare: no challenge, 0.4 s) for the plain, non-Chromium fetch of `faqs.neoseeker.com`. Not investigated further (working around it would mean spoofing headers); gallery images need a follow-up, e.g. fetch them through Chromium.
- Multi-page stress, as the app downloads: 5 consecutive Castlevania Dawn of Sorrow wiki pages 8 s apart all returned 200 in 1.0-2.8 s (95-102 KB each), no challenge, no restart.
- Resources (768 MB cap, 1.5 CPU): idle hub before any browser fetch 85 MB; peak 713 MB (cold start through the first Neoseeker challenge, close to the cap, so do not lower `mem_limit`); 430-520 MB and ~150 % CPU during the stress;
  after the 120 s idle close Chromium is gone (only `node` remains) but the container still reports ~300-425 MB, about half of it file cache/tmpfs.
- Sandbox on (no `--no-sandbox`), unauthenticated requests 401, loopback and off-list URLs 403.

**Decision (2026-12-14): the hub runs on the home server, published through the user's Pangolin (VPS edge, WireGuard tunnel via
Newt).** Inbound requests arrive through the VPS; the hub's outbound fetches leave from the home connection, which is what
Cloudflare scores. Pangolin resource auth is off (the app cannot pass an SSO page), so the hub key is the only gate. Memory cap on the
home server is 1536 MB (the 768 MB default leaves too little headroom for a cold Neoseeker challenge); raise `memswap_limit` with it.
Pangolin target health checks must use `GET /healthz` over http; the hub returns 404 on `/`, which marks the target unhealthy (503).

## Platform choice

Superseded in part: a Flutter port is under consideration after the UI discipline phase (see ROADMAP phase 6). The reasoning below still
holds for WebViews: HTML guides and Cloudflare fetching need one in any framework.

Capacitor over React Native. The app's heavy parts are HTML rendering (a WebView either way), text layout, and HTTP
scraping (I/O-bound). RN would still use a WebView for guides and wouldn't help scraping, while Capacitor lets the web
prototype *be* the app, with native plugins for HTTP, filesystem, Keystore, and controller input. Revisit only if the reader
needs native-feeling long-list scrolling at scale; a native Kotlin reader screen can be dropped in later via a Capacitor plugin.

## Android hardening checklist (not done yet)
- API keys (AI, RA) and the hub key in Android Keystore via a secure-storage plugin, not localStorage. (The hub key currently sits in localStorage with the other settings; backups never include settings.)
- WebView-based fetcher plugin for provider fetches (see Fetching). CapacitorHttp for non-Cloudflare hosts only.
- ML Kit-free translation or opt-in only (the audited app's ML Kit pulls Google telemetry libs).
- Use a content blocker list in the WebView (EasyList) rather than a proxy.
- Offline store: Room-equivalent (SQLite via Capacitor plugin) + saved HTML as single files with inlined assets.

## Content flow
```
frontend (web now, Capacitor later)
   |  talks only to
ContentService   core/src/content/service.ts   search / listGuides / getGuide, result TTL cache, offline library, backup
   |  GameStore (interface)                     one record per game (see Data model): IndexedDB (web)
   |  GuideStore (interface)                    downloaded guide bodies: IndexedDB (web), SQLite/filesystem later
   |  GuideProvider (interface)
providers/<site>/   one folder per site: scraping + any site-specific cleanup
   |  HttpClient (interface)                    ProxyHttpClient -> server BrowserFetcher (Chromium) today
toViewDoc()      core/src/content/view.ts      GuideContent -> ViewDoc (text blocks + TOC, sandboxed html, or pages) for any UI
```
Fetching a guide always saves it, so "cached" and "downloaded" are the same thing; the Library tab is the offline guide list.
New site = new folder under `providers/` + one line in `createProviders` (core/src/index.ts).

Multi-page guides (`kind: 'pages'`) are downloaded and stored as one guide. The web reader offers two modes (setting `pageMode`): **Pages** (contents
list grouped by TOC heading, one page at a time with prev/next) and **Scroll** (`joinPages`: every page in one document, jump-to menu tracks position).
Links between pages of the guide (`findPage`) stay in the reader. Readers never infer structure (guides' heading conventions vary too much): the
only navigation is what the source states (wiki TOC, the author's own TOC/anchors). Rendering-only adjustments: spoilers tap to reveal, inline colors
authored for white pages get their lightness flipped for the dark theme (hue kept), dead images hidden.

**Images.** Image guides (`kind: 'image'`: GameFAQs maps, Neoseeker gallery maps/charts) are one or more full-size images; the reader fits them
to the width, tap for actual size. When a guide is saved, ContentService also saves every image it shows (`imageUrls`/`fetchAssets`,
core/src/content/assets.ts) into `content.assets`, keyed by original URL, via `HttpClient.getBytes` (best effort: failures, non-images,
images over 8MB and anything past 80MB per guide stay remote). Readers swap in local URLs with `localizeImages`; blob URLs work inside the
sandboxed frame because it keeps the app's origin. GameFAQs map images live on the Cloudflare host, so they only work saved (via Chromium,
`/proxy?bytes=1`). Guides saved before this have no assets and load images remotely.

**Library.** Games with saved guides (`groupLibrary`, core/src/content/game.ts): pinned games first, then most recently read. Filter
matches game titles only; search inside content stays within one guide. A game can be marked finished (and hidden). Re-download is per
guide and replaces the saved copy only once the new one has fully arrived. Storage: usage against the browser quota
(`navigator.storage.estimate`), `persist()` requested once, warning at 80% with the biggest and least recently read (unpinned) guides as
candidates. Nothing is ever deleted automatically. `navigator.storage` only exists in secure contexts (https, localhost, the Capacitor app),
so over plain-http LAN the storage line is absent. Bookmarks are reading positions with a label from the nearest author contents heading or page
title; "bookmark here" or pick a contents entry/page.

### Data model
One `GameRecord` per game (core/src/content/game.ts), keyed `<provider>:<gameId>`; small (no guide bodies), loaded whole, saved whole behind `GameStore`.
- Identity: `title`, `platform`, `sources` (provider + game id on each site). Slots for later phases: `art` (`url` and/or saved `image`), `meta`
  (`year`), `achievements`. All empty today.
- `guides: SavedGuide[]`: `key` (`<provider>:<guide id>`), `ref`, `savedAt`, `bytes`, and the reading state: `lastReadAt`, `position`
  (source line, or page + fraction), `reflow`, `bookmarks`. Guide bodies (text/pages/images with saved assets) stay in `GuideStore`, keyed by
  guide key, so the list never loads 400KB bodies.
- `lastGuide` (resume target; its `position` is where to resume), `pinned`, `finished`.
- A game record outlives its last guide (pin/finished/art are kept); the Library only lists games with saved guides.

Web persistence is IndexedDB db `guide-shelf` v3: `games` (records), `body` (guide bodies), `state` (flags). **Migration** (`migrateLegacyData`,
web/src/idbStore.ts; pure transform `gamesFromLegacy` in core) runs once at startup, before the UI: it folds the old `meta` store (guide list),
`state/shelf` (pins, finished, last read, bookmarks) and localStorage `guide-shelf.position` / `guide-shelf.reflow` into game records, writing
games and the `games-migrated` flag in one transaction. The old stores and keys are left in place untouched (a rollback copy; nothing reads them).
Settings (including AI/RetroAchievements keys) stay in localStorage and are never part of game data.

**Backup** (core/src/content/backup.ts): `exportGames(keys?)` -> one JSON file (`format: guide-shelf-backup`, `version: 1`) holding whole games:
the records plus guide bodies, binary (images, art) as `{"$b64": ...}`. Per game or everything. No settings or credentials by construction.
`importBackup` merges (`mergeGame`), never drops: guides are unioned; for a guide on both sides the newer download supplies the copy, the more
recently read side supplies position/reflow/`lastReadAt`, bookmarks are unioned by id; `pinned`/`finished` are kept if either side has them;
`lastGuide` is the most recently read guide; title, platform, art, meta, achievements stay as here unless empty. Web UI: per-game export in the
Library row, export all / import in Settings > Library. In the Android app the file goes through Capacitor Filesystem (cache) + Share (the
WebView ignores download links); import uses a plain file input, which the WebView hands to the system picker. The whole file is built as one
string, so a very large library should be exported per game.

**Reader state.** Reading position is saved per guide in its game record: the source line for text guides, page plus fraction through it for site
HTML, so it survives text size, rewrap and rotation. A−/A+ sit in each reader's sticky bar; text guides scale from the size at which 80
columns fit, HTML guides change size in place (no frame reload, so find marks and position stay).

### Text guides
- Shown **as authored** by default: monospace, scaled so 80 columns fit the width at the default size; larger sizes wrap lines (pre-wrap, hanging
  indent under each line's own indentation) instead of scrolling sideways. "Rewrap" (`splitBlocks`, joins
  hard-wrapped prose) is an opt-in per guide, because it can misjudge tables. Blocks it keeps as authored shrink so their widest line fits.
  80 columns fit the target landscape screens (4:3 and 16:9 handhelds) at a readable size.
- **Contents = the author's own list** (`declaredToc`, core/src/text/toc.ts). It finds the guide's declared "Table of Contents"/"Contents"/"Index",
  parses entries (numbering, levels by numbering style, Ctrl+F search codes like `[WK01]`/`CNTR`/`#1`), then locates each entry in the body:
  by search code, then by a heading that repeats the entry's number, then by a standalone heading-shaped line; always after the previous
  entry. Entries it cannot place are shown disabled. Guides with no declared list get no contents menu. The old heuristic heading detector
  was removed: on real guides it returned ASCII art and bestiary lines as headings.
- Measured on 14 real TXT guides (9 authors, 2000-2015; `test/fixtures/corpus`): 11 declare a list, 258/273 entries located (94.5%),
  spot-checked as correct lines. Regression floor in `test/text.test.ts`.
- **Find** is literal and case-insensitive (`findMatches`) in every reader: TXT (lines or rewrapped blocks), HTML (text-node marks in the
  frame), and multi-page guides (Pages mode counts per page and steps across pages; Scroll mode marks the joined document). Old guides are
  designed for Ctrl+F, so this is the universal fallback. Site HTML renders in an iframe sandboxed without scripts; `allow-same-origin` lets the
reader size it to its content and intercept links.

## Providers
Contract: `GuideProvider { searchGames, listGuides, fetchGuide }` in `core/src/types.ts`.
- GameFAQs: verified live and on fixtures (search, list with section/size/date/badges, multi-chunk TXT guide). Fetching is a plain GET, reliable once the host is warmed;
  a degraded page (no rows, no "no results" notice) is retried once, then falls back to the grouped `/search`, then errors.
  Maps (`/map/<id>-slug` rows) are image guides (id `map/<id>`, unscored, so never "top picks"); the page has one `img#gf_map`, src
  `.../map/<id>?raw=1` on the Cloudflare host. Gaps: HTML guides are not handled.
  - **Game search ranking:** uses the product search `/search_advanced?game=` (one row per platform, with release year), not `/search`. `/search` groups platforms
    into one row per game and links a single product (Android for *Chrono Trigger*), so the SNES original (`/snes/563538`) never appeared, and `&page=N`
    did not help. The product page's own order is popularity (its sort menu also offers date/MetaScore/user rating, unused); `rankGames` (providers/gamefaqs/rank.ts)
    then orders: exact normalized title, title starting with the query, title containing every query word, rest. Exact matches sort by release year, so the
    original platform comes first. Page 2 (tokenised URL) is not fetched.
  - **Guide ranking:** the list page exposes no numeric rating, star count or view count. Signals used (`scoreGuide`): badges (*Most Recommended*, *Highest Rated*,
    *FAQ of the Month*, which GameFAQs derives from user votes), section (Full Game Guides over In-Depth, foreign language penalised), size (capped, proxy for
    completeness), recency, and a bonus when the guide's platform equals the chosen game's. Guide lists are per game, shared across platform products. `ContentService.listGuides` sorts
    by `score`; `topGuides(game, n=3)` returns the best n (empty for providers with no scores). Top 3 for SNES *Chrono Trigger*: 17035, 8268, 55027.
- Neoseeker: verified live and on fixtures. Search uses the site's own JSONP endpoint `/api_proxy/itemtitles/` (the `/?q=` form is ignored
  server side). Its result `url` is `/<slug>/walkthrough` for games that have one; the game is still `/<slug>/`. Games `/<slug>/`, list `/<slug>/faqs/`,
  TXT guides are one page (`#faqtxt pre`). `#markupfaq` wraps every FAQ; HTML guides have no `<pre>` (e.g. *Parasite Eve II* 3065457, 800KB):
  author's own `.toc` linking `<a name>` anchors, then the `#faqtxt` body. The site nav is dropped and `.hidden_text` spoilers become generic `gs-spoiler`.
  Its `i.neoseeker.com/ffi/` images 404 at the origin (dead upstream, not a hotlink block); the reader hides failed images.
  - **Wiki walkthroughs** (Neoseeker's own guides, mostly newer games): MediaWiki at `/<slug>/walkthrough`, linked from the FAQ page nav ("Guide"); when
    `/faqs/` 404s the provider probes `/walkthrough` directly. The ordered TOC is `.wiki-toc ul` (`li.heading` groups; several entries can be #anchors into
    one page) and spans `walkthrough/`, `guides/` and `lists/` pages. Every page is fetched (1.5s apart, blocked pages retried after 10s/30s) into one
    `pages` guide, bodies from `#wiki-content .mw-parser-output` with ads/embeds/comments stripped and URLs made absolute. *Castlevania: Dawn of Sorrow* is
    26 pages, ~430KB, ~1.5 min. Cloudflare 403'd the 24th page of a second back-to-back download, hence the retry.
  - Gallery rows (maps/charts, `a.image_faq`, link `#&gid=1&pid=N`) are image guides with id `img-<row id>` (the `r<id>` element id; the
    link's pid differs on some rows). Full-size URL from the page's PhotoSwipe items (`src` + `elId`), else the thumbnail minus `_thumb`.
    The same image is sometimes listed twice (88 rows, 82 images for Chrono Trigger).
- Zelda Dungeon: stub. It is a wiki, likely WebView + save-offline, not scraping.
- RetroAchievements: real, uses documented `API_GetGameInfoAndUserProgress` / `API_GetGameList` with user key.
- YouTube: server `/media/resolve` via yt-dlp. Client side not wired.

## AI
Any OpenAI-compatible `/chat/completions` (OpenAI, Ollama, llama.cpp, vLLM, OpenRouter). `summarizeGuide` map-reduces
guides larger than `chunkChars`. Browser needs the endpoint to allow CORS or go through server `/ai/chat`; Android calls it directly.

## Known gaps / next steps
See `docs/ROADMAP.md` (priority order, device-testing checklist, follow-ups).

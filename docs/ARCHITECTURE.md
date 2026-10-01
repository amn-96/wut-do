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
- Search is the weak spot: `GET /search?game=` often returns the empty "popular games" page; results appeared reliably when the form was submitted in-page.

`HttpClient` therefore has two real implementations, same core code on top:
1. **Server `BrowserFetcher`** (built): Playwright/Chromium on the server, behind `/api/v1/proxy`. Used by the web prototype.
2. **Device WebView fetcher** (not built, **unverified**): a hidden Android WebView is Chrome, so it should pass the same challenge and shares its cookie jar.
   Plan: Capacitor plugin that loads a URL in an off-screen WebView and returns the DOM. Native HTTP (OkHttp/CapacitorHttp) will probably fail like curl.
   The audited app very likely does something similar (it advertises WebView browsing/saving); that is inference, not verified.

| Concern | Device WebView | Server Chromium |
|---|---|---|
| Passes Cloudflare | expected, unverified | yes (verified, with care) |
| Privacy | queries go straight to source | server sees queries; fine for a self-hosted, LAN-only box |
| Ops | none | Chromium + RAM on host |
| yt-dlp | impractical (Python) | works |

Server stays required for YouTube regardless. Do not host it publicly: it has no auth and fetches arbitrary allowlisted URLs.

## Platform choice

Capacitor over React Native. The app's heavy parts are HTML rendering (a WebView either way), text layout, and HTTP
scraping (I/O-bound). RN would still use a WebView for guides and wouldn't help scraping, while Capacitor lets the web
prototype *be* the app, with native plugins for HTTP, filesystem, Keystore, and controller input. Revisit only if the reader
needs native-feeling long-list scrolling at scale; a native Kotlin reader screen can be dropped in later via a Capacitor plugin.

## Android hardening checklist (not done yet)
- API keys (AI, RA) in Android Keystore via a secure-storage plugin, not localStorage.
- WebView-based fetcher plugin for provider fetches (see Fetching). CapacitorHttp for non-Cloudflare hosts only.
- ML Kit-free translation or opt-in only (the audited app's ML Kit pulls Google telemetry libs).
- Use a content blocker list in the WebView (EasyList) rather than a proxy.
- Offline store: Room-equivalent (SQLite via Capacitor plugin) + saved HTML as single files with inlined assets.

## Providers
Contract: `GuideProvider { searchGames, listGuides, fetchGuide }` in `core/src/types.ts`.
- GameFAQs: selectors **verified against real fixtures** (search results, guide list, multi-chunk TXT guide); search via GET is flaky (see Fetching).
- Neoseeker, Zelda Dungeon: stubs. Zelda Dungeon is a wiki, likely WebView + save-offline, not scraping.
- RetroAchievements: real, uses documented `API_GetGameInfoAndUserProgress` / `API_GetGameList` with user key.
- YouTube: server `/media/resolve` via yt-dlp. Client side not wired.

## AI
Any OpenAI-compatible `/chat/completions` (OpenAI, Ollama, llama.cpp, vLLM, OpenRouter). `summarizeGuide` map-reduces
guides larger than `chunkChars`. Browser needs the endpoint to allow CORS or go through server `/ai/chat`; Android calls it directly.

## Known gaps / next steps
1. Neoseeker provider (fixture `search.html` captured; real search is a form on `/` with `q`+`searchby`), multi-page HTML saving; Zelda Dungeon.
   Make GameFAQs search reliable (form-submit flow).
2. Offline library storage + saved guides.
3. HTML reader (sandboxed iframe/WebView, TOC extraction, in-guide search).
4. YouTube client + player UI.
5. Capacitor project + native HTTP + secure storage.
6. RA game-id lookup by title (console list filter).

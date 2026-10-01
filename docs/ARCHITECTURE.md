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

## Why on-device scraping, with a server only where it must exist

| Concern | On-device | Server proxy |
|---|---|---|
| CORS | none (native HTTP) | needed only in a browser |
| Cloudflare (GameFAQs/Neoseeker 403 datacenter IPs, confirmed) | residential/mobile IP, WebView can pass challenges | likely blocked, one IP rate-limited for all users |
| Privacy | queries go straight to the source site | server sees every query + IP |
| Ops | none | host, patch, uptime |
| yt-dlp | impractical (Python) | works |

So: `HttpClient` abstraction. Browser dev uses `ProxyHttpClient`; Android uses Capacitor native HTTP; both give the same
core code. The server is **required only for YouTube** (yt-dlp) and as a dev convenience. A hosted server would also be the
only thing seeing user data, which is why the app does not depend on it.

## Platform choice

Capacitor over React Native. The app's heavy parts are HTML rendering (a WebView either way), text layout, and HTTP
scraping (I/O-bound). RN would still use a WebView for guides and wouldn't help scraping, while Capacitor lets the web
prototype *be* the app, with native plugins for HTTP, filesystem, Keystore, and controller input. Revisit only if the reader
needs native-feeling long-list scrolling at scale; a native Kotlin reader screen can be dropped in later via a Capacitor plugin.

## Android hardening checklist (not done yet)
- API keys (AI, RA) in Android Keystore via a secure-storage plugin, not localStorage.
- Native HTTP plugin (CapacitorHttp) for all provider fetches.
- ML Kit-free translation or opt-in only (the audited app's ML Kit pulls Google telemetry libs).
- Use a content blocker list in the WebView (EasyList) rather than a proxy.
- Offline store: Room-equivalent (SQLite via Capacitor plugin) + saved HTML as single files with inlined assets.

## Providers
Contract: `GuideProvider { searchGames, listGuides, fetchGuide }` in `core/src/types.ts`.
- GameFAQs: drafted, **selectors unverified**.
- Neoseeker, Zelda Dungeon: stubs. Zelda Dungeon is a wiki, likely WebView + save-offline, not scraping.
- RetroAchievements: real, uses documented `API_GetGameInfoAndUserProgress` / `API_GetGameList` with user key.
- YouTube: server `/media/resolve` via yt-dlp. Client side not wired.

## AI
Any OpenAI-compatible `/chat/completions` (OpenAI, Ollama, llama.cpp, vLLM, OpenRouter). `summarizeGuide` map-reduces
guides larger than `chunkChars`. Browser needs the endpoint to allow CORS or go through server `/ai/chat`; Android calls it directly.

## Known gaps / next steps
1. Capture fixtures, fix GameFAQs selectors, implement Neoseeker (multi-page HTML saving).
2. Offline library storage + saved guides.
3. HTML reader (sandboxed iframe/WebView, TOC extraction, in-guide search).
4. YouTube client + player UI.
5. Capacitor project + native HTTP + secure storage.
6. RA game-id lookup by title (console list filter).

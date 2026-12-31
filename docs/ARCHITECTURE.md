# Architecture

The big picture only; the [index](README.md) lists the rest.

## Layers

```
packages/core    TypeScript, zero platform deps. Providers, content layer, TXT reflow/TOC, AI client, RA client.
                 Talks to the network only through the HttpClient interface.
packages/server  The hub: Hono server, Chromium-backed proxy, AI passthrough, yt-dlp (not in the image). Disk cache of raw upstream responses (no DB), builds guide archives from that cache with core's parsers, API-key auth.
packages/web     React + Vite UI. Consumes core directly. Wrapped by Capacitor for Android (WebViewFetchPlugin, brightness plugin).
```

**Logic goes in core, never in web.** The UI is a thin shell so a port (Capacitor, Flutter, native) only redoes rendering. A port needs core's `HttpClient` on native HTTP
and the OpenAI-compatible AI calls; see [the client contract](hub/api.md#client-contract-for-ports).

## Content flow
```
frontend
   |  talks only to
ContentService   core/src/content/service.ts   search / listGuides / getGuide, result TTL cache, offline library, backup
   |  GameStore (interface)                     one record per game: IndexedDB (web)
   |  GuideStore (interface)                    downloaded guide bodies: IndexedDB (web)
   |  GuideProvider (interface)
providers/<site>/   one folder per site: scraping + site-specific cleanup
   |  HttpClient (interface)                    device WebView fetcher, or ProxyHttpClient -> hub (see fetching.md)
toViewDoc()      core/src/content/view.ts      GuideContent -> ViewDoc (text blocks + TOC, sandboxed html, or pages) for any UI
```
New site = new folder under `providers/` + one line in `createProviders` (core/src/index.ts).
Fetching a guide always saves it, so "cached" and "downloaded" are the same thing; the Library is the offline guide list.

## Platform choice
Capacitor over React Native: the heavy parts are HTML rendering (a WebView either way), text layout and I/O-bound scraping, so RN would not help, while Capacitor lets the web prototype be the app with native
plugins for HTTP, filesystem, browser (external links), brightness and (planned) Keystore and controller input. A Flutter port is under consideration after the UI discipline phase; HTML guides and Cloudflare
fetching need a WebView in any framework.

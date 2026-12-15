# Guide Shelf

Self-hostable, privacy-respecting game guide browser/reader. Prototype: web frontend first, Android (Capacitor) later.
Inspired by Pixel Guide / Pocket Codex. See `docs/ARCHITECTURE.md`.

```sh
npm install
npm test                  # core unit tests (reflow, TOC, AI client)
npm run dev:server        # http://127.0.0.1:8787  (proxy, yt-dlp, AI passthrough)
npm run dev:web           # http://localhost:5173
```

Android app (Capacitor, `packages/web/android`), for handhelds such as the Retroid Pocket Duo:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=/opt/homebrew/share/android-commandlinetools PATH=/opt/homebrew/opt/openjdk@21/bin:$ANDROID_HOME/platform-tools:$PATH
adb connect 192.168.1.30:5555
npm run android           # build web, sync, assemble debug APK, adb install -r (ADB_SERIAL overrides the device)
```

The app fetches on the device by default (Settings > Fetch mode; a hidden WebView for the Cloudflare sites) and falls back to the server when a Server URL is set; "Server only" skips the device path. Its page origin is `http://localhost`, so start the server with
`HOST=0.0.0.0 CORS_ORIGIN=http://localhost` (add `CHROMIUM_PATH=...`), and set Settings > Server URL in the app to the server's LAN address
(default `http://192.168.1.20:8787`). The Android Back button goes one level up (reader panel, reader, Add Game / Settings, home).

Status: GameFAQs (TXT guides, maps, ranked search and top-3 guide picks) and Neoseeker (TXT and HTML guides, gallery maps, multi-page wiki
walkthroughs) work end to end: search, guide list, reader (text as authored with the author's own contents list, optional rewrap; multi-page
guides as pages or one continuous scroll; find in every guide; text size controls; remembers your place), and an offline library (IndexedDB)
that saves guides with their images (grouped by game, last read first, pins, finished games, bookmarks, re-download, storage use).
Core text tooling, AI client and RetroAchievements client work. Zelda Dungeon is a stub.
The target sites sit behind Cloudflare and need a real browser engine, so the server fetches them with headless Chromium
(`CHROMIUM_PATH=/path/to/chrome npm run dev:server`). See `docs/ARCHITECTURE.md`.

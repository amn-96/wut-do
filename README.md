# Guide Shelf

Self-hostable, privacy-respecting game guide browser/reader. Prototype: web frontend first, Android (Capacitor) later.
Inspired by Pixel Guide / Pocket Codex. See `docs/ARCHITECTURE.md`.

```sh
npm install
npm test                  # core unit tests (reflow, TOC, AI client)
npm run dev:server        # http://127.0.0.1:8787  (proxy, yt-dlp, AI passthrough)
npm run dev:web           # http://localhost:5173
```

Status: GameFAQs (TXT guides, maps, ranked search and top-3 guide picks) and Neoseeker (TXT and HTML guides, gallery maps, multi-page wiki
walkthroughs) work end to end: search, guide list, reader (text as authored with the author's own contents list, optional rewrap; multi-page
guides as pages or one continuous scroll; find in every guide; text size controls; remembers your place), and an offline library (IndexedDB)
that saves guides with their images (grouped by game, last read first, pins, finished games, bookmarks, re-download, storage use).
Core text tooling, AI client and RetroAchievements client work. Zelda Dungeon is a stub.
The target sites sit behind Cloudflare and need a real browser engine, so the server fetches them with headless Chromium
(`CHROMIUM_PATH=/path/to/chrome npm run dev:server`). See `docs/ARCHITECTURE.md`.

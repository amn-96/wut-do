# Guide Shelf

Self-hostable, privacy-respecting game guide browser/reader. Prototype: web frontend first, Android (Capacitor) later.
Inspired by Pixel Guide / Pocket Codex. See `docs/ARCHITECTURE.md`.

```sh
npm install
npm test                  # core unit tests (reflow, TOC, AI client)
npm run dev:server        # http://127.0.0.1:8787  (proxy, yt-dlp, AI passthrough)
npm run dev:web           # http://localhost:5173
```

Status: core text tooling, AI client, RetroAchievements client, and the GameFAQs provider (verified on real fixtures) work.
The target sites sit behind Cloudflare and need a real browser engine, so the server fetches them with headless Chromium
(`CHROMIUM_PATH=/path/to/chrome npm run dev:server`). Neoseeker/Zelda Dungeon are stubs. See `docs/ARCHITECTURE.md`.

# Guide Shelf

Self-hostable, privacy-respecting game guide browser/reader. Prototype: web frontend first, Android (Capacitor) later.
Inspired by Pixel Guide / Pocket Codex. See `docs/ARCHITECTURE.md`.

```sh
npm install
npm test                  # core unit tests (reflow, TOC, AI client)
npm run dev:server        # http://127.0.0.1:8787  (proxy, yt-dlp, AI passthrough)
npm run dev:web           # http://localhost:5173
```

Status: core text tooling + AI client + RetroAchievements client work. **Scrapers are unverified**: target sites 403 datacenter IPs,
so selectors need fixtures captured from a normal connection (`docs/FIXTURES.md`).

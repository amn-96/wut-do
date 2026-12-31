# Roadmap

What is built and what is next. Design lives in `docs/ARCHITECTURE.md` and `docs/DESIGN.md`, measurements in `docs/findings/`, parked ideas in `docs/feature_ideas.md`.
The README's "Currently implemented" list is the short version of Done.

## Done
- Sources: GameFAQs (ranked search, top picks, text and HTML guides, maps), Neoseeker (text, HTML, galleries, multi-page wikis), Zelda Dungeon, Steam Community, the RetroAchievements set guides, and RomM for your own library.
- Reader: the author's own contents list, optional rewrap, find, bookmarks, remembered position, chapter scrubbing, image lightbox, three backgrounds, per-screen brightness, OLED burn-in protection.
- Library: per-game records, pins, finished, background download queue, New badges, backup and restore, keep progress when deleting a guide.
- Fetching: on the device (hidden WebView for Cloudflare) or through the hub, with Auto, On device and Server only modes.
- Hub: Docker image with headless Chromium, device pairing, admin page, a raw-response cache, and ready-made guide archives that other devices unpack instead of scraping.
- Reading state (place, bookmarks, AI summaries and searches) synced between devices and the web app through the hub.
- AI summaries from any OpenAI-compatible endpoint, saved per guide.
- AI search inside a guide: questions answered from its passages, with links to their spots.
- RetroAchievements: a game's achievements and your progress, from its long-press menu.
- The app as an installable, offline web app served by the hub at `/app/`; RomM, RetroAchievements and AI credentials inherited from the hub.

## Next
- Fix AI summaries on non-walkthrough sections: the model flags whether the section is a walkthrough, and only then is the steps layout used.
- Game-first search: pick a game, then pick a source. Partly done: with RomM connected the library is searched first; without RomM the source is still picked first.
- Gamepad navigation: D-pad focus app-wide, button glyphs, hotkeys, L/R scrolling in the reader.
- Stale hub archives: show them to the user, and have the hub refuse uploads built by a different parser. Partly done: older-parser archives show as rebuilding on the admin page and the hub rebuilds them at startup; uploads with another parser stamp are still accepted.
- Searches: a new search should replace a pending one. The hub client's timeouts are done.
- First open of the sidebar and contents drawer, and the first overscroll stretch on Home, drop frames.
- RetroAchievements: icons in guides next to where each is earned (the API has no location data; needs matching on text).
- YouTube walkthroughs, keep-screen-on, delete undo.

## Deferred
- Device mode: reuse the WebView's Cloudflare cookies for native HTTP (faster downloads).
- Hub: server-side game metadata (ScreenScraper or RomM). Partly done: RomM cover art and links are on the hub; no ScreenScraper.
- Local AI with guide images in the context; per-site rules for summary item links.
- AI search: an embedding model on the device.
- A Flutter rebuild for a more native feel. The Capacitor app has to be solid first, and the core tests act as the port's spec.
- Store the AI, RomM and hub keys in the Android Keystore instead of localStorage (backups never include settings).
- Right-stick scrolling of the bottom screen while a game runs on the top screen.
- Pokédex data from a ROM hack, read from the user's own ROM inside the app (a much larger scope change).

## Smaller follow-ups
- HTML guide bookmarks show "N% through"; label them from the nearest heading.
- Re-downloading a never-opened guide moves its game up the "last read" order.
- Text position restore can be 1-3 lines off after a rewrap toggle.
- A game whose art scrape fails is retried once per session, not remembered.

## Parked
- AI walkthrough prettifier (`docs/feature_ideas.md`).

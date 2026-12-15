# Roadmap

What is next, in priority order. Design and findings live in `docs/ARCHITECTURE.md`; parked ideas in `docs/feature_ideas.md`.
Update this file when an item is done or the order changes.

## Done
- GameFAQs: ranked game search, top-3 guide picks, TXT guides, image maps.
- Neoseeker: search, TXT and HTML guides, gallery maps, multi-page wiki walkthroughs (pages or continuous scroll).
- Reader: text as authored with the author's own contents list, optional rewrap, find in every guide, A-/A+, remembered position,
  bookmarks.
- Offline library: guides saved with their images, grouped by game (last read first), pins, finished games, re-download, storage use
  and warning.
- Phase 0: text above the fit size wraps with a hanging indent (no sideways scroll); reader backgrounds Paper / Grey / OLED Black;
  icon font subset at build time (5.4MB -> ~300KB, `packages/web/scripts/subset-icons.mjs`).
- Phase 1: per-game records (`GameRecord`: identity, art/meta/achievements slots, saved guides with position and bookmarks, last read,
  pinned/finished), one-time migration from the old IndexedDB/localStorage data, export/import per game and full app (JSON, no credentials;
  Capacitor Filesystem + Share on Android). See ARCHITECTURE.md "Data model".
- UI per `docs/DESIGN.md`: M3 tokens (`theme.css`), nav rail, one shared reader bar (auto-hide), contents/bookmark/text-size sheets,
  restyled search, library, settings; theme mode and preset color seeds. Android shell via Capacitor (immersive, installs with `npm run android`).

## Device testing (2026-12-14, Retroid Pocket Duo, web UI in Chrome over LAN)
Target is landscape retro handhelds (AYN Thor, Retroid Pocket Duo): the guide on one screen at 4:3 or 16:9, not portrait phones.
- 80-column text guides fit as authored on 16:9 and 4:3; scrolling is smooth.
- GameFAQs top-3 picks are a reasonable first pass with the full list as fallback.
- Offline: a saved guide opened with the fetch server stopped.
- Rewrap reads well; kept blocks (tables, dividers) now shrink to fit instead of scrolling sideways.
- Browser chrome takes ~30% of the 960px bottom screen; the Capacitor shell removes it.

## Next
Spec: `docs/APP_GUIDING_PRINCIPLES.md` (product), `docs/DESIGN.md` (visual). Phases 0-1 done; phases 0-3 = viable standalone app on device.

2. **Home + reader per principles**: no rail; game grid with art (scraped from the guide's site, grey name tile fallback); "+ Add Game"
   pill opens search; tap game = resume; game menu (long-press / overflow / X) with bookmarks; reader side options panel (left/right,
   pinnable, hides on scroll) with contents, bookmarks, text, backgrounds, per-screen brightness (native).
   OLED burn-in protection: chrome auto-hides when idle (incl. the progress hairline), small periodic pixel shift, idle dim.
3. **Device fetching**: hidden WebView for Cloudflare hosts, plain native HTTP otherwise, server as fallback. App works without the Mac.
4. **Gamepad**: D-pad focus navigation app-wide, button glyphs, X/Y hotkeys, reader D-pad/L/R scroll.
5. **Sources**: Neoseeker ranking, GameFAQs HTML guides, Zelda Dungeon (+ image lightbox: tap, pinch, double-tap, pan), source
   order/enable settings.
6. **Integrations**: RomM (browse library to search, artwork), RetroAchievements per game; credentials in Keystore.
7. **Polish**: dynamic color, motion, keep-screen-on, delete undo. YouTube walkthroughs.

Deferred: right-stick scrolling of the bottom screen while a game runs on the top screen.

## Smaller follow-ups
- HTML guide bookmarks show "N% through"; label them from the nearest heading or author anchor.
- Re-downloading a never-opened guide moves its game up the "last read" order (save time stands in until it is read).
- Text position restore can be 1-3 lines off after rewrap toggles.

## Parked
- AI walkthrough prettifier (`docs/feature_ideas.md`). Revisit after device testing shows how often the deterministic reader falls
  short.

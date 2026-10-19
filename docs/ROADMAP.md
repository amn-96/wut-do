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

## Next
1. **Device testing** (needs the test device). Decide or verify:
   - Default for text guides in portrait: 80 columns as authored drops to ~9px at 412px wide. As authored in landscape, rewrap in
     portrait, or one default?
   - Pinch-zoom on maps (fit width / actual size).
   - Storage line, `persist()` and the 80% warning (only available in a secure context, so not testable on the http LAN prototype).
   - Whether the GameFAQs top-3 picks are the guides you would actually choose.
   - General reading comfort: text size defaults, sticky bars, tap targets.
2. **Capacitor project**: Android shell, native HTTP (device fetching instead of the server proxy where Cloudflare allows), secure
   storage for keys. Store implementations for guides and the shelf on device.
3. **Neoseeker ranking**: top picks from the list's rating column; the wiki walkthrough is the natural first pick.
4. **GameFAQs HTML guides** (none in fixtures yet; capture one first).
5. **YouTube**: client and player UI on top of the server's `/media/resolve`.
6. **Zelda Dungeon**: likely a WebView with save-offline rather than scraping.
7. **RetroAchievements**: look up the game id by title (console list filter).

## Smaller follow-ups
- HTML guide bookmarks show "N% through"; label them from the nearest heading or author anchor.
- Re-downloading a never-opened guide moves its game up the "last read" order (save time stands in until it is read).
- Text position restore can be 1-3 lines off after rewrap toggles.

## Parked
- AI walkthrough prettifier (`docs/feature_ideas.md`). Revisit after device testing shows how often the deterministic reader falls
  short.

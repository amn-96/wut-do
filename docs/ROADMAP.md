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
1. **Touch pass**: tap targets and the crowded reader bar, sized for small landscape screens.
2. **Native device work**: native HTTP (device fetching instead of the server proxy where Cloudflare allows), secure storage for keys,
   Dynamic color plugin, keep-screen-on, controller key mapping (L/R page, Start bar, Y find, X contents), map pinch zoom.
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

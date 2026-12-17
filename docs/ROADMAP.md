# Roadmap

What is next, in priority order. Design lives in `docs/ARCHITECTURE.md`, measurements in `docs/findings/`; parked ideas in `docs/feature_ideas.md`.
Update this file when an item is done or the order changes.

## Done
- GameFAQs: ranked game search, top-3 guide picks, TXT guides, image maps.
- Neoseeker: search, TXT and HTML guides, gallery maps, multi-page wiki walkthroughs (pages or continuous scroll).
- Reader: text as authored with the author's own contents list, optional rewrap, find in every guide, A-/A+, remembered position,
  bookmarks.
- Offline library: guides saved with their images, grouped by game (last read first), pins, finished games, re-download, storage use
  and warning.
- Download speed (#7, `docs/findings/2026-12-download-speed.md`): hub images fetched in-page, 4 per host (ALttP 74-82 s to 19-20 s); hub rate-limit defaults raised; ZD page delay 0.5 s. Needs a hub redeploy (by hand) and a Duo check of the WebView path.
- Zelda Dungeon (#2): picking a game in Add Game queues its walkthrough (`GuideRef.primary`) with no further tap; the other pages stay listed.
- External links (#22): a link that leaves the guide asks "Open <host/path>?" (Sheet), then opens with `@capacitor/browser` (Chrome Custom Tab on Android, `window.open` on the web). The frame no longer has `<base target="_blank">` or popup sandbox flags. Needs a Custom Tabs browser (Chrome) on the device.
- Background downloads (#6): `ContentService.enqueue(ref)` queues guides, one at a time, in memory only (lost if the WebView is killed);
  Add Game stays put, the home FAB shows progress, and a saved-but-never-opened guide (`lastReadAt` unset) is badged New on its tile and in
  the game menu. Guides saved before this change and never opened show New too.
- Phase 0: text above the fit size wraps with a hanging indent (no sideways scroll); reader backgrounds Paper / Grey / OLED Black;
  icon font subset at build time (5.4MB -> ~300KB, `packages/web/scripts/subset-icons.mjs`).
- Phase 1: per-game records (`GameRecord`: identity, art/meta/achievements slots, saved guides with position and bookmarks, last read,
  pinned/finished), one-time migration from the old IndexedDB/localStorage data, export/import per game and full app (JSON, no credentials;
  Capacitor Filesystem + Share on Android). See ARCHITECTURE.md "Data model".
- UI per `docs/DESIGN.md`: M3 tokens (`theme.css`), one shared reader bar (auto-hide), restyled search and settings; theme mode and preset
  color seeds. Android shell via Capacitor (immersive, installs with `npm run android`).
- Phase 2 (device-verified on the Duo): no rail. Home grid of game tiles with scraped box art (GameFAQs, Neoseeker; saved in the game record,
  lazy backfill, grey name tile as fallback), Settings icon and "+ Add Game" FAB, tap = resume the last guide at its position. Game menu
  (long-press or overflow): guides, bookmarks across guides, pin, finished, re-download, export, delete. Reader: header plus a side options
  panel (left/right, pinnable) with text size, rewrap, background, brightness, contents, bookmarks. Per-screen brightness
  (native plugin, window attribute only). OLED protection: reader chrome idle-hides, home header/FAB and a pinned panel drift, idle dim with
  a setting. Server URL field no longer capitalizes or autocorrects and lowercases the scheme.

- Local AI summary (2026-12-16): sparkle button in the reader bar explains the contents entry / page you are in, from your spot onward (whole section sent for context, text only, trimmed around your spot to `aiMaxChars`). The reply shape (key items, summary, steps) is enforced with a JSON-schema `response_format` and laid out by the app. Summaries are saved per guide (reader panel > Summaries, one card each, delete asks first; included in backups); key items found in the guide are tappable chips that open find at your spot and minimize the sheet to a floating button that morphs back open. Prompt editable in Settings > sparkle icon. OpenAI-compatible endpoint under Connections > Local AI (URL, key, model all required). Deferred: images (#37), asking questions (needs RAG over chunked guides).

- Connections (Settings > server icon) is its own page: guide hub card and RomM card (URL, API key, Pair device, Test).

## Device testing (2026-12-14, Retroid Pocket Duo, web UI in Chrome over LAN)
Target is landscape retro handhelds (AYN Thor, Retroid Pocket Duo): the guide on one screen at 4:3 or 16:9, not portrait phones.
- 80-column text guides fit as authored on 16:9 and 4:3; scrolling is smooth.
- GameFAQs top-3 picks are a reasonable first pass with the full list as fallback.
- Offline: a saved guide opened with the fetch server stopped.
- Rewrap reads well; kept blocks (tables, dividers) now shrink to fit instead of scrolling sideways.
- Browser chrome takes ~30% of the 960px bottom screen; the Capacitor shell removes it.

## Next
Spec: `docs/APP_GUIDING_PRINCIPLES.md` (product), `docs/DESIGN.md` (visual). Phases 0-2 done; phases 0-3 = viable standalone app on device.

Order (decided 2026-12-14): working app with the planned sources first, then UI discipline, then the architecture decision.
Hand-rolled CSS stays for now.

3. **Device fetching** (built, partly verified on the Duo): hidden WebView for Cloudflare hosts, `CapacitorHttp` otherwise, server fallback, Settings fetch mode and fetch log.
   Cloudflare passes on device, but the system WebView aborts the app after several consecutive page loads (multi-page wiki walkthroughs); see ARCHITECTURE.md "Fetching" and `docs/findings/`.
   Watching (2026-12-14): the Duo only offers "Android System WebView" (AOSP `com.android.webview` 133), which hits a fatal
   dangling-raw_ptr check; Play Store WebView builds (e.g. Pixel) likely don't. Workaround on the Duo: Fetch mode "Server only".
   Fix if it persists or other handhelds show it: run the fetch WebView in its own process so a crash only drops the fetcher and the
   server fallback takes over. Then re-run the Neoseeker HTML / wiki / gallery checks and the interactive-challenge overlay.
3b. **Paired scraping hub**: built 2026-12-14, tested on a Debian VPS. `packages/server` is the Docker app `guide-shelf-hub` (README: Hub; design and
   datacenter-IP results in `docs/findings/2026-12-cloudflare.md`): Bearer API keys on every endpoint (rotation list, constant-time compare), failed-auth throttle, per-key and per-IP rate
   limits, allowlist plus public-IP-only fetches (SSRF), AI/media allowlists, CORS list, no secrets in logs, lazy Chromium with the sandbox on, non-root/read-only/no caps.
   App: Settings > Server API key (sent by `ProxyHttpClient`; not in backups). Result: GameFAQs passes from the datacenter IP, **Neoseeker does not** (interactive Cloudflare
   challenge never clears), so a VPS hub covers GameFAQs only. Home-server test: everything passes, including 5 consecutive wiki pages.
   **Deployment: home server behind Pangolin** at a public https URL, Pangolin auth off, hub key as the gate, 1536 MB cap.
   Deployed at `/srv/wutdo-hub` on the home server by Forgejo CI on push to `main` (compose project `guide-shelf-hub`; `.env`, `secrets/`, `data/` live there).
   Still open: Neoseeker gallery images 403 on the
   plain fetch of `faqs.neoseeker.com` (fetch through Chromium); end-to-end app-to-hub test over TLS; pairing UX (test connection,
   QR/paste); Keystore storage for the key; yt-dlp and local AI on the hub.
4. **Sources**: Neoseeker ranking, GameFAQs HTML guides, source order/enable settings.
   **Zelda Dungeon built 2026-12-14** (provider, image lightbox, lazy sized images, offline images; see ARCHITECTURE.md "Providers"): verified in desktop Chromium at 640x480 with touch emulation against captured real pages,
   not yet on the Duo. Reader backgrounds (Paper/Grey/OLED) verified with a contrast check on six real pages (#4). Open: the hub on the home server needs no change (the host is already allowed), non-walkthrough `/wiki/` pages (TotK shrines/quests; the wiki `Walkthrough:` chapters of Tears of the Kingdom and Echoes of Wisdom are done, #14), videos, lightbox close button does not idle-hide.
5. **UI discipline (device feedback 2026-12-14, phase 2 build)**: (1) noticeable lag/jank opening drawers and scrolling; root-cause
   with a WebView profile before fixing (suspects: one DOM node per guide line on 10k+ line guides, scroll handlers setting React
   state, shadows, layout-triggering animations, timers). Budget: scrolling a large guide and opening the panel at 120fps on the Duo (both
   panels run at 120Hz) and 60fps on Snapdragon 662 class (CPU throttled, or a real Duo Lite); <2s cold start. (2) Icons and toggles misaligned: icons are the Material Symbols font
   (ligatures), controls are hand-rolled CSS styled after M3; fix alignment in our CSS.
   **Status (2026-12-14): (1) mostly done**, see `docs/findings/2026-12-reader-perf.md`. Panel pin removed; as-authored chunks are one text
   node (150 DOM nodes); rewrap tree cached so toggling back is a swap. Cold start 1.7 s; scrolling p95 7 ms at 1x/4x/6x; panel open no long
   tasks. Remaining miss: the first rewrap toggle (about 1.3 s at 4x, 2.2 s at 6x); fix by grouping prose runs or building the tree incrementally.
   (2) icons/toggles alignment not started.
   (3) Visual pass (device feedback 2026-12-14). Pick one style from the mockups (`docs/mockups/styles.html`) first, then:
   - Home: only the library grid scrolls. The header is a fixed bar and "+ Add Game" floats over the grid. The header is too tall for a
     landscape handheld; make it compact.
   - Overall look is basic, not the glass/Material You blend in DESIGN.md. The reader looks locked to the amber color cast.
   - One selector style app-wide. Settings' theme picker differs from every other control, and the segmented pill is busy and
     disliked; replace both.
   - The reader top bar is out of step with the rest of the app. Tapping the text should toggle it, like a media player.
   - Reader scrollbar: when chapters are detected, holding the scrollbar drags between chapters.
   - Try alternate glyphs for the reader's side-panel button.
   **Status (2026-12-14):** blend style built (`docs/DESIGN.md` 3, `docs/mockups/blend.html`): M3 roles from material-color-utilities,
   Material You via `DynamicColorPlugin`, pastels and monochromes, glass bars/panel, Low Performance Mode, radio rows everywhere, fixed
   home bar, settings reordered with Connection behind the wifi icon, tap toggles the reader bar, `view_sidebar`. Renamed Game Guide Duo
   (working title; app id unchanged). Chapter scrub on the scrollbar built (#5, `ScrubBar.tsx`; device feel test pending). Not done: home-bar hairline variant to compare on device.
   **Scroll lock (#8, 2026-12-15):** open sheets, the reader panel and the lightbox lock the page scroll (`body:has(...)` in `styles.css`); scrims swallow drags. Verified in desktop Chromium at 640x480 with touch emulation; not yet on the Duo.
6. **Architecture decision (flagged)**: leaning toward a Flutter port for a native feel (M3, smooth lists, D-pad focus). Gate before any
   porting: (1) the Capacitor app works end to end on device, (2) strong functional tests in core (providers on real fixtures, text
   reader logic, data model, backup, fetch fallback) that act as the port's spec, (3) profiling numbers from phase 5. HTML guides and
   Cloudflare fetching stay WebViews in any framework.
7. **Gamepad**: D-pad focus navigation app-wide, button glyphs, X/Y hotkeys, reader D-pad/L/R scroll. After the decision, since focus
   handling depends on the framework.
8. **Integrations**: RomM MVP built 2026-12-16 (ARCHITECTURE.md "RomM"; device-tested through a LAN proxy: browse, art, search hand-off; pairing approval not yet tested end to end).
   Next: RomM in unified search (no source picker), RetroAchievements per game, credentials in Keystore.
9. **Polish**: dynamic color, motion, keep-screen-on, delete undo. YouTube walkthroughs.

Deferred: right-stick scrolling of the bottom screen while a game runs on the top screen.

## Phase 2 skips and follow-ups
- Controller X hook: the game menu opens from `Home`'s `menuKey` state; phase 7 only has to set it for the focused tile.
- Idle dim is a black veil over the web view, not a lowered window brightness; it works the same in a browser. Revisit if the veil
  turns out not to save enough power on the Duo's panels.
- A game whose art scrape fails (or whose site has none) is retried once per app session, not remembered. Neoseeker's game page only
  offers a ~70px box image, so its tiles are soft.
- The reader's "bookmark a section" picker and the image reader's fit/actual-size button were dropped with the bottom sheets (tapping an
  image still toggles; the zoom lightbox is phase 4).
- The near-full-storage warning no longer lists biggest / least-recent guides; delete from a game's menu (it shows the game's size).
- Delete has no undo yet (phase 9).

## Android hardening (not done)
- API keys (AI, RA) and the hub key in Android Keystore via a secure-storage plugin, not localStorage (backups never include settings).
- Content blocker list (EasyList) in the WebView rather than a proxy.
- Translation only opt-in or ML Kit-free (the audited app's ML Kit pulls Google telemetry libs).
- Offline store: SQLite via a Capacitor plugin, saved HTML as single files with inlined assets.

## Smaller follow-ups
- HTML guide bookmarks show "N% through"; label them from the nearest heading or author anchor.
- Re-downloading a never-opened guide moves its game up the "last read" order (save time stands in until it is read).
- Text position restore can be 1-3 lines off after rewrap toggles.

## Parked
- AI walkthrough prettifier (`docs/feature_ideas.md`). Revisit after device testing shows how often the deterministic reader falls
  short.

# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The release workflow uses the section matching `VERSION` as the release notes, so add the section in the same commit that bumps `VERSION`. A final release folds its release candidates under it, each in a `<details>` block.

## [0.3.4] - Unreleased
A livelier overlay and cover art fixes.

### Added

- With a guide open, the floating handle shows the game's cover with a small WutDo badge.

### Changed

- The overlay panel and the AI summary and search sheets open from their button as a widening circle and close back into it. The handle's hold menu stretches out of the handle.
- AI summaries of story, discussion or intro sections show a plain summary instead of forcing it into steps.
- Bulbapedia shop, status ailment, shard and similar reference tables are laid out as lists. Update or re-download affected guides to see them.

### Fixed

- The hub web app saves RomM covers and thumbnails again; it had not fetched them since 0.3.0.
- SteamGridDB no longer picks a bundle or spin-off over the game itself when a guide leaves off the series name.

### Changed

- Shorter README, with a guide search demo (repo only).

## [0.3.3] - 2026-12-31
Bugfixes for "Available on the Hub", and SteamGridDB as an artwork provider.

### Added

- **SteamGridDB** cover art, with your own API key in Settings or `STEAMGRIDDB_API_KEY` on the hub.

### Fixed

- Games listed as "Available on the Hub" now get artwork the same way on-device guides do.
- Accents and apostrophes no longer trip up artwork matching, including the RomM lookup.

### Changed

- With SteamGridDB, a new cover art fallback order: RomM, SteamGridDB, RetroAchievements, libretro-thumbnails, then the guide site itself. Saved art is upgraded automatically if you provide a SteamGridDB key.
- Documentation cleanup (repo only).

## [0.3.2] - 2026-12-30
Animated sprites move again, and the Pokédex goes back faster.

### Fixed

- Animated sprites, such as Bulbapedia's Gym Leaders, were saved as still images since 0.3.1. Update or re-download affected guides to restore them.
- Going back from a Pokémon to the Pokédex list no longer stalls.

## [0.3.1] - 2026-12-30
Sharper guide images and updates from your hub.

### Added

- **Update from hub**, per game or all at once from Tools.

### Changed

- **Sharper images** in Bulbapedia and Zelda Dungeon guides: up to 1024px wide, sprites up to 128px. Update or re-download to get them.
- **PNG images are recompressed** with minimal quality loss, to about a fifth of their size in our tests. JPEGs are left as they are.

### Fixed

- Re-downloading a guide added to another game no longer makes a second card.

## [0.3.0] - 2026-12-30
Pokémon game walkthroughs from Bulbapedia and a fully offline Pokédex are now supported.

### Added

- **Bulbapedia walkthroughs** for each Pokémon game, with trainer, boss, item and wild Pokémon tables made to fit your screen.
- **Offline Pokédex:** stats, types, abilities, evolutions and moves as they are in your game. Open it from Tools, a game's menu, or by tapping a Pokémon in a guide.
- **Offline Mode** in the Hub settings. If your hub can't be reached, the app now stops trying for a while and offers Reconnect to Hub.
- Android shows a notification while downloads run, and the new `wh` command on the hub lists and builds cached guides.

### Changed

- **The Android app is much smaller.** On-device guide search now downloads its engine: tap Set up in Settings > Integrations > AI Providers. Models you already have are kept.
- Upright screens are tidier, with an overflow menu in the reader, and menus and pickers have a new look.
- Update the app and hub together, since the hub's saved guides only work with a matching app. Pre-cache is gone from the hub's admin page.
- Guide search and AI summaries make better sense of tables.

### Fixed

- Add Game no longer gets stuck on an unreachable RomM, and an unresponsive hub no longer holds up downloads.
- The web app finishes updating even if you close it partway, and loads faster over a slow connection.

<details>
<summary>0.3.0-rc.4 - 2026-12-30</summary>

Better behaviour away from your hub, a finished Pokédex on the hub, and a hub command line.

### Added

- Offline Mode, in the Hub settings, stops the app talking to the hub.
- When the hub can't be reached, the app stops trying for five minutes and marks the Tools button. Reconnect to Hub there, or Test connection, tries again at once.
- `wh` on the hub lists the guides in its cache and builds their archives from it, with Tab completion and without contacting a site.

### Changed

- The hub builds the Pokédex once, and your devices download it as a single file.
- Pre-cache is gone from the admin page; add guides in the web app.
- Android needs this version to use the hub's saved guides again.

### Fixed

- A request the hub never answers now fails after two minutes, so it can't hold up the downloads behind it.

</details>

<details>
<summary>0.3.0-rc.3 - 2026-12-30</summary>

The Pokédex gets sprites and a scroll bar, and the hub's web app works better over a slow connection.

### Added

- The Pokédex has a scroll bar you can drag, on its own screen and in the reader's sidebar. It shows the Pokédex number you're at.
- The Pokédex has sprites, each from the generation that introduced the Pokémon. It's about 3 MB in all, and a Pokédex you already downloaded needs downloading again.

### Fixed
- The web app updates even if you close it partway: the next launch carries on where it stopped.
- The hub compresses what it sends, so the web app, guides and the Pokédex download faster.

### Changed
- The hub keeps a cached page for 30 days before fetching it from the site again, up from 7.

</details>

<details>
<summary>0.3.0-rc.2 - 2026-12-30</summary>

Downloads carry on in the background.

### Added
- Android shows a notification while anything is downloading, and when it finishes or fails out of sight.

### Fixed
- The Pokédex download continues when you leave its screen, and is listed with your other downloads (web app too).
- Add Game no longer stops at an unreachable RomM: after 5 seconds you pick a guide site instead.

</details>

<details>
<summary>0.3.0-rc.1 - 2026-12-30</summary>

Pokémon game walkthroughs from Bulbapedia and a fully offline Pokédex are now supported.

### Added
- **Bulbapedia walkthroughs:** full guides for each Pokémon game, with trainer, boss, item and wild Pokémon tables made to fit your screen.
- **Offline Pokédex:** stats, types, abilities and evolutions as they are in your game. Download it once and it works anywhere.
- Open the Pokédex from a game's menu, or tap a Pokémon in its guide to look it up.

### Changed
- Guide search and AI summaries make better sense of tables.
- Long page titles stay on one line.
- A new Tools button on Home holds the Offline Pokédex and Browse Library (RomM).

</details>

## [0.2.2] - 2026-12-28
Fully on-device embedding for RAG guide search (experimental). An on-device LLM for the answers is planned.

### Added
- **Embed and search guides with no server (Android).** On an AYN Odin 3, a long guide takes about 12 s on the NPU, 26 s on the GPU and under 2 minutes on the CPU (11,600 / 5,300 / 1,300 tokens/s).
- **NPU acceleration** on supported Snapdragon chips, used automatically once it passes a quick test; GPU or CPU otherwise.
- Advanced Management to delete each guide's search data, and a separate "Use My Own AI Server" override.

### Changed
- Metadata and AI providers now live under Integrations. The Providers page and its guide site switches are gone.

## [0.2.1] - 2026-12-28
Steam guides, box art without RomM, and hub guides that stay listed when the hub is out of reach.

### Added
- Steam Community guides as a source, no account needed. Games RomM has matched to Steam go straight to their guides.
- Box art from libretro-thumbnails for games RomM has no cover for.
- Settings > Providers: choose which sites are searched and where artwork comes from.
- See what is using storage, for the whole library or one game, and clear guide search data without losing saved answers.

### Changed
- Home has a single card layout with guide site logos, sorted by Recent or A-Z. The wide and box layouts are gone.
- Hub guides stay listed, greyed out, while the hub is unreachable.
- Covers take about a tenth of the space, including ones already saved, and RomM lists keep their art on the device instead of fetching it each time.
- **Update the hub and the app together.** Hub guides stay hidden until both are on 0.2.1 and the hub has rebuilt them, which it does by itself.

### Fixed
- Add Game can find games that are not in your RomM library: it asks which guide site to search, and offers the others if that one has no match.
- Android: a guide's contents list no longer draws a shadow around every entry.

## [0.2.0] - 2026-12-27
Ask questions about a guide, smoother motion across the app, and all hub management on one admin page.

### Added
- Guide search: ask a question about the open guide and get an answer with numbered links to the passages it came from, saved and synced like summaries. It needs an embedding model on your AI server; EmbeddingGemma 300M is recommended.
- Drag a bottom sheet up, such as an AI summary, or tap its handle to expand it to nearly the whole screen.
- Settings pages, RomM folders and Add Game's guide list slide sideways. Add Game grows from its button and popups fade in and out.
- Delete archived guides from the hub's admin page.

### Changed
- The reader's sparkle button opens a menu, where the section summary is now Help, and one AI job runs at a time. The Summaries tab is now AI Content, also opened from that menu; it lists searches too and keeps the newest 75 entries per guide.
- Low Performance Mode keeps animations. Only Reduce Motion turns them off.
- The hub's address now opens a single admin page with Overview, Guides, Devices and Settings tabs.
- **The hub's `/library`, `/in-progress` and `/reader` pages and the `/webstate` API are gone.** Read in the web app at `/app/`; an existing `webstate.json` is left on disk.

### Fixed
- Sync, Pin and Finished fill solid when on, so on and off are distinct on every color.
- Reduce Motion now stops all movement, including the side panel; the reader bars fade instead of sliding.
- Settings opens already blurred, instead of showing the page behind it sharply for a moment first.
- Web app: the reader no longer shows the browser's scrollbar beside its own, or a brightness slider that did nothing. On iPhone and iPad the scrollbar needs iOS 18.2 or newer.

## [0.1.9] - 2026-12-27
Read offline on any device with the new web app, and set up your integrations once on the hub.

### Added
- `/app` on the hub is now an installable PWA that offers all offline guide features on any platform that supports PWAs (iPhone, Windows etc).
- Credential pass-through from the hub: set all your integration credentials in the hub's `.env` once and they'll automatically be picked up by every device. Check "Use Hub-Configured Credentials".

### Changed
- **The hub now requires https.** Devices using an `http://` hub address must switch.
- The hub login can now fetch and upload guides.
- Local AI settings moved to Integrations.
- Low Performance Mode: the page jumps when you let go of the scroll bar instead of following the drag.

### Fixed
- Settings no longer scroll sideways on phones held upright, and the app no longer reopens dimmed.
- Reader bars hide completely and blur as strongly as before 0.1.7, and the percent is right as soon as a guide opens.
- Hub web reader works in Safari: no more stuck guides, blank images or dead links.
- Covers of guides on the hub are saved instead of searched for on every launch.

## [0.1.8] - 2026-12-26
Pick up where you left off on another device: reading progress now syncs through the hub.

### Added

#### Hub Sync
- Your guide state, including your position, bookmarks, and summaries, syncs between devices via the WutDo Hub. The sync initializes with "first in": the first device to trip the sync workflow for a given guide will send its state to the hub. Requires hub 0.1.8.
- Sync can be turned off via the game's overflow menu (hold down on its card).
- Deleting a game from your device always leaves sync data on the hub.
- Sync conflicts are decided by merge and most recent.

### Changed
- Game overflow menu icons are grouped and now arrange cleanly on narrow devices like phones.
- Clearer icon for "Re-download".

## [0.1.7] - 2026-12-24
RetroAchievements support, settings split into pages, and faster fetching when the hub is blocked or slow.

### Added
- RetroAchievements: add your login under Settings > Integrations to see a game's achievements from its long-press menu, with its set guide when there is one.
- RetroAchievements set guides as a search source, no login needed.
- Box art from RetroAchievements for games RomM has no cover for.
- Settings > About with links to GitHub, the changelog and Obtainium.

### Changed
- Settings are split into Appearance, Hub, Integrations and About pages.
- The glass blur is lighter.
- The overlay handle fades when left alone and shifts slightly over time to protect OLED screens.

### Fixed
- Downloads no longer wait about 30 seconds per request on a site that challenges the hub: the app fetches on the device after a refusal or 10 seconds of silence.
- Pressing Enter in Add Game no longer opens the source list.

## [0.1.6] - 2026-12-20

### Added
- Overlay mode: fold the reader into a small floating handle over a running game (needs "Display over other apps"). Tap the handle to open the guide as a panel over the game, where it keeps its page; long-press for Swap screen / Full app / Close.
- Overlay panel menu (⋮ in the reader bar and on Home): Full app, Swap screen, Hide.
- Long-press the fold button to move the app to the other screen on dual-screen devices.
- Hub favicon, iOS and Android home-screen icons, and web manifest.
- On-device profiler (`npm run profile`) and `docs/PROFILING.md`.

### Changed
- Overlay code adapted from Game Twin (GPL-3.0-or-later); see `docs/THIRD_PARTY_GAMETWIN.md`.

### Fixed
- Scrolling up in long guides hitched while the reader bar was showing: scrub bar chapter ticks each had their own GPU layer, which the bar's blur composited every frame.
- A once-a-minute hitch from the burn-in drift restyling the whole page.
- Reader bar scroll updates now run once per frame.

## [0.1.5] - 2026-12-18

### Added
- Custom color theme: pick any color by hex code or RGB sliders (Settings > Appearance > Color > Custom).
- Hub web UI: appearance settings (light/dark, presets, custom color) from the dashboard.
- Hub web reader: reading place, bookmarks and summaries are kept on the hub (`DATA_DIR/webstate.json`) instead of in the browser.
- Home and game menu show each guide's source (GameFAQs, Pixel Guides, ...).
- Debug builds install beside the release app as "WutDo Debug".

### Changed
- Lists use filled, floating cards instead of outlined rows.
- Add Game: tapping a game with a main walkthrough downloads it and returns home; its other guides are behind the row's menu or a long-press.
- Screen close animation is slower (320ms).

## [0.1.4] - 2026-12-18

### Added
- Hub web pages: login (`HUB_USER` / `HUB_PASSWORD`), dashboard, library of hub archives, the app's reader, an in-progress job list naming the device (or Hub) behind each job, and the admin page at `/admin`.
- Hub web reader: AI summaries through the hub's own model (`OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`).
- Hub library: RomM cover art linking to the game in RomM (`ROMM_URL`, `ROMM_API_TOKEN`).
- Reader: adjustable side margins (default 8px).
- Hub Docker image for amd64 and arm64: `ghcr.io/amn-96/wut-do-hub`, with `compose.hub.yaml` to run it without a clone.

### Changed
- Hub: the job list moved from `GET /hub/precache` to `GET /jobs`.

## [0.1.3] - 2026-12-18

### Added
- Pixel Guides provider (pixelguides.org): each game is one guide with an introduction, then its chapters and reference pages (bosses, items, maps) as two contents groups.
- Settings shows the app version.
- Hub: pick which providers a search covers; guide rows show pre-cache progress; queued jobs show how many are ahead.
- Hub: `NUM_JOB_WORKERS` runs archive builds (cache reads) in parallel; fresh pre-caches still run one at a time.

### Changed
- Add Game picks its source from a dropdown. With RomM connected, searches go to the library and a tapped game picks its guide site.
- Site results for a library game list its platform's matches first.
- RomM pairing opens a dialog with the steps and code box.
- Hub: archive builds are listed apart from pre-cache jobs.

## [0.1.2] - 2026-12-18

### Added
- Add Game searches your RomM library first, with cover art; tapping a game picks the guide site to search it on. Without RomM it is unchanged.
- Site search results already in your RomM library are marked "In Library", matched by exact title and platform.

### Changed
- RomM pairing now starts in RomM: create a token in Settings > Client API Tokens > Pair device and enter its code in the app. The old approve link lost its page behind OIDC logins.
- Hub: archives built by older parser code are rebuilt from its cache at startup, so a parser update no longer hides them from devices.

### Fixed
- Potential fix for the launch image covering the screen when long-pressing a text box to paste an API key on some devices.

## [0.1.1] - 2026-12-17

### Changed
- Blocked pages are skipped, saved as placeholders and refetched later; a hub 403 falls through to the device so its WebView can ask you to clear the challenge.
- Hub: keys live in `./data` with the rest, `API_KEYS` works without a key file, the compose project and image are named `wutdo-hub`, hidden guides built by another app version are listed, and the app reads the paired device name from `/health`.
- Releases are pre-releases only when the version has a suffix such as `-beta.1`.

### Security
- App backups are off, the share FileProvider exposes only the cache, and Settings warns when the hub URL is plain http outside your network.

## [0.1.0] - 2026-12-17

First beta, built for landscape retro handhelds (Retroid Pocket Duo, AYN Thor).

### Added
- Guide providers: GameFAQs (ranked search, top-3 picks, TXT guides, image maps), Neoseeker (TXT, HTML, multi-page wiki walkthroughs) and Zelda Dungeon.
- Reader: guide text as authored with its own contents list, optional rewrap, find in guide, text size, Paper / Grey / OLED Black backgrounds, image lightbox, bookmarks, remembered position.
- Offline library: guides saved with their images, grouped by game on a home grid with box art; pins, finished games, re-download, storage use.
- Background download queue with New badges on unread guides.
- Backup: export and import per game or the whole app.
- Optional guide hub for Cloudflare-protected sites.
- Optional local AI summaries of the section you are reading (OpenAI-compatible endpoint).
- RomM connection and device pairing.
- Material You styling with a Low Performance Mode, and OLED burn-in protection.

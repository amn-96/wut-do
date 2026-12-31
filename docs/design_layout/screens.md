# Shell, screens and handheld rules

## Shell and home

<img src="media/home.png" width="48%" alt="Home: game grid">
<img src="media/game-menu.png" width="48%" alt="Game menu sheet">

No navigation rail. The home screen is the game library; everything else hangs off it.

- **Home** (`Home.tsx`): title, game filter, "Hide finished", Tools menu and settings icon (top right); a one-line storage summary with a slim meter (turns `--warn` at 80%); a grid of game tiles; "+ Add Game" extended FAB (pill, `--md-primary-container`) bottom right. Tiles are filled cards, `minmax(280px, 1fr)`: 88dp wide 2:3 art on the left (the name when there is no art), then title (2 lines at most), platform and the logo of each guide site (`SourceIcon.tsx`), so every card is the same height. The app bar's sort button switches between Recent (last read) and A-Z; pinned games lead in both. Badges: pin (top left), finished check (finished tiles are dimmed), hub cloud (bottom right; a cloud with a down arrow when the hub has a newer copy, and the menu's Re-download becomes Update from hub). Tap = open the game's last-read guide at its saved position (no last guide: the most recent). Long-press or the 3-dot overflow (top right of the tile) = game menu. 
- **Game menu** (`GameMenu.tsx`): bottom sheet titled with the game: Pin, Mark finished, Achievements, then Sync, Re-download, Upload to hub, Delete as a second group (two full-width rows on narrow screens) (confirm, with "Keep progress?" ticked: bookmarks, position and summaries return if the guide is downloaded again) as a row of buttons; its guides (tap opens at the saved position, "Last read" chip), with a Pokédex row under them for Pokémon games (Back returns to the menu); its bookmarks across all guides (tap opens the guide at that spot); its storage by part (guide text is left out, as each guide's row has its size), with a small Clear RAG search data icon under the Game Search Data size when it has any.
- **Add Game**: full screen under a top bar with Back; the [search flow](#search-add-game). Tapping a saved guide opens it. Tapping an unsaved guide queues it and stays on the screen (the row shows queued / progress / failed, tap to retry); downloads run one at a time and add the game to home (art fetched in the background) without opening the reader. While the queue is busy the home FAB shows the guide, progress and "+N queued" and still goes to Add Game. A saved guide never opened is badged New (tile, menu row).
- **Settings**: full screen with a glass top bar, Back, and a Connection (wifi) button at the right ([Settings](#settings)).
- **Reader**: full-bleed. Top header, progress line and bottom bar hide on scroll down, return on scroll up or any tap on the text. Side options panel (right edge, by its button; overlays the text, locks page scroll while open): Display (brightness, background, text size, rewrap, page mode), Bookmarks (add at the current line, list, remove). Contents open from the floating bottom bar. Details under [Guide reader](#guide-reader).
- **Achievements**: per game, a full screen opened from the game menu.
- Back = Android back / controller B, always one level up.
- Safe areas: pad with `env(safe-area-inset-*)`; handheld bezels are usually inset-free, but keep it.
- Height budget (dp, assuming a 360-540dp-high window): app screens 100% minus a 56dp top app bar, which collapses on scroll (M3 "small, scroll-away"). No persistent bottom bars on any screen except the reader's own bar.
- Window classes: `>= 840dp` wide = two-pane where useful (search: list left, preview right); `< 840dp` = single pane. Media queries use both axes: `@media (max-height: 480px)` switches to compact density (rows 48dp instead of 56dp, 8dp paddings). `@media (orientation: portrait)` is not styled beyond not breaking.
- Dual screen: app opens on whichever screen it was launched; the reader never spans the hinge. A "reader on top screen, search/library on bottom" mode is out of scope for v1; layouts must not assume either screen exclusively (4:3 and 16:9 both work with the same rules).

### Input model (gamepad parts planned)

- All controls are `<button>`/native inputs with logical tab order; D-pad moves focus, A = click, B = back, shoulder buttons L/R = page up/down in the reader, Start = toggle reader bar. Mapped through key events (Android delivers gamepad keys as `Gamepad`/key events).
- `:focus-visible` ring always shown when the last input was a key/gamepad: `outline: var(--focus-ring); outline-offset: 2px`. Never remove outlines.
- Hover styles are optional extras, gated on `(hover: hover)`; touch never depends on them. Press state = `--state-press` overlay.

## Screens

### Search (Add Game)

<img src="media/add-game.png" width="48%" alt="Add Game search">

- With RomM connected, a typed search goes to the RomM library and picking a game asks which site to search. Without it, a Source dropdown picks the site first.
- The field gets focus on open; submitting closes the soft keyboard so results are visible.
- Two-pane when width >= 840dp: games list left, guide list right. Selecting a game loads guides into the right pane, left stays. Single pane below that: guides replace the games list; back chevron returns.
- Top picks: 3 cards, `--accent-tint` leading bar (4dp), title-medium title + body-medium meta (`platform · author · size · format`), "Top pick" chip on the first only if ranked. Directly below, "All guides" list in compact rows. Maps and images are a collapsed disclosure row ("Maps and images (n)").
- Each guide row shows a "saved" check chip if in library; tap opens the reader; an unsaved guide is queued instead, with its progress in the row's meta line.
- Tap target = whole row (>= 56dp).

### Guide reader

<img src="media/reader.png" width="48%" alt="Text guide">
<img src="media/reader-options.png" width="48%" alt="Options panel">

Goal: ~95% of window height is reading area when the bar is hidden; >= 88% when visible on a 360dp-high window.

**Reader bar** (`ReaderBar.tsx`, one component for text, paged and HTML guides):
- Single row, 56px high (`--bar-h`), never wraps, over the content (overlay, not push) so showing/hiding does not reflow text or lose position. [Glass](tokens_components.md#shape-glass-elevation-type) with a hairline bottom edge; 3dp progress track under it.
- Left to right: Back, title with the current section below it (ellipsis), reading percent, Find, Bookmark here, Options (`view_sidebar`).
- Auto-hide (reader-mode style, default): the bar slides away as soon as you scroll down into the text; scroll up or any tap on the text toggles it, like a media player. A 2dp progress hairline (reading position) at the top edge shows while the chrome is awake. Pinned (do not auto-hide) while Find is open. Setting: "Reader bar: auto-hide / always show / hide".
- Idle hide (OLED protection): after `chromeHideSec` (setting, default 10 s, Never allowed) without any input the header, the progress track and the panel hide, even without scrolling. Any input restores them; the touch that wakes them is not also a tap.
- Scrub bar (`ScrubBar.tsx`): a 28dp-wide touch strip on the edge opposite the options panel, with a 48dp thumb. It shows and hides with the bar and the idle hide (no timer of its own), except while held. Dragging anywhere on it scrolls; holding shows a bubble with the chapter name, "Chapter n of m" and the percent. Ticks mark the author's contents entries (text guides, and the page starts of a multi-page guide in scroll mode); other readers get the thumb and the percent only. A chapter start within 4px pulls the thumb onto it; there is no hard snap, so fine positioning inside a long chapter still works. Per move it only writes transforms and text from refs (no React state), and the readers' layout-reading position tracking waits until release. In Low Performance Mode the page does not follow the drag: only the thumb and bubble move, and the page jumps once on release (a cancelled drag stays where it was).
- Position is saved as a source line (existing `Position {line}`), survives rewrap, text size and bar toggles.

**Options panel** (`ReaderPanel.tsx`): 312dp wide, a card inset `--float` from the right edge (always right: on the left its button and the back button would trade places), glass on `surface-container-low`, `--radius-xl`, over a 34% scrim. The setting "Scrollbar side" moves only the scrub bar. Opened from the bar; slides in over the text and never changes the reading width. The page behind it cannot scroll (any open sheet, panel or lightbox locks it). Closes on idle, on Back, on Close, on a scrim tap and after picking a contents or bookmark entry. Icon tabs with an underline indicator: Display, Bookmarks, AI Content, and Pokédex for Pokémon games.
- Display: Background (dropdown with swatches), Text size and Margins (steppers), Brightness (slider + System), Rewrap (switch).
- Bookmarks: "Bookmark here" at the current line, then the list (tap jumps, trash removes). Image guides have no bookmarks and no text size.
- Brightness is per screen and per app: a native plugin (`ScreenBrightnessPlugin.java`) sets the Activity window's `screenBrightness`, so it only touches the display the app is on, only while the app is in front. Leaving the reader or pausing the app restores the system value (`BRIGHTNESS_OVERRIDE_NONE`); returning reapplies it. A value of "System" sends no override. The slider is shown only in the Android app.

**Find**: replaces the title area in the bar with an input + "3 / 17" + prev/next (48dp); closes with X or Back; matches `--reader-hit`, current `--reader-hit-cur`. Soft keyboard covers half the screen, so the text region scrolls to keep the current hit in the visible top half (`visualViewport`-aware).

**Text as authored (default)**: monospace, `--reader-lh-mono`, no wrap, `white-space: pre`. Default size auto-fits 80 columns to the reader width (existing `fitPx`: capped at `DEFAULT_FONT` and floored at 8px, the smallest size Android WebView draws). Horizontal pad 12dp. Larger sizes, or a width too narrow for 80 columns at 8px wrap lines under their own indentation instead of scrolling sideways. Text is never reflowed in this mode.

**Rewrap**: prose paragraphs in `--font-ui` at `--reader-lh-prose`, `max-width: var(--reader-measure)` (centered on wide screens); tables/dividers/ASCII art blocks (existing `pre` blocks) keep monospace on `--reader-code-bg` with `--radius-sm`, 8dp padding, shrunk to fit (existing `prePx`) with a floor of 7px, then horizontal scroll. A small "monospace" label is not needed; background marks them.

**HTML guides** (iframe, `HtmlFrame.tsx`): injected stylesheet maps theme tokens to the frame (`--reader-bg/fg/link`), forces `img{max-width:100%}`, tables scroll horizontally inside their own container, text size scales via `font-size` on the frame root. Same bar and the same Find. Paged (multi-page wiki) guides add a Page mode (Pages / Scroll) choice under Display. In Pages mode a bottom bar as high as the header holds previous, the current section's name (opens the contents sheet) and next; it hides with the header and returns at the end of a page.

**Image maps** (`ImageReader.tsx`): fit to the screen by default; tap toggles actual size (pixelated), panned by scrolling. Captions show when there are several images.

**Reading density rules**: no margins larger than 12dp at top/bottom, no section headings, no sticky footers; status (position, find count) only inside the bar or panel.

### Settings

<img src="media/settings.png" width="48%" alt="Settings">

Full screen under a top bar (Back, title). The root lists the pages; each page is cards with the section title in `primary`.
- Appearance: Appearance (Theme, Color), Performance (Low Performance Mode, Reduce motion), Reader (Background, Text size, Scrollbar side, Multi-page guides), Screen protection (hide controls after, dim after).
- Hub: connection (server URL, API key, pairing, device name, fetch mode, Test connection). In the web app: Log out.
- Integrations: Use Hub-Configured Credentials (not in the web app), then rows for two pages:
  - Metadata Providers: RomM and RetroAchievements accounts (not in the web app), and Artwork (RomM, libretro-thumbnails, RetroAchievements, Guide sites, in the order they are tried).
  - AI Providers: Use My Own AI Server (only while hub credentials are on and the hub has AI), the AI server and On this device (neither in the web app), an AI prompts row, and Advanced Management: a game card (art, game, guide, where, size) for each guide's search data in each store, with a sparkle-trash button.
- About: Library (storage by part; export, import; clear RAG search data, delete all), version and links, Attributions (one line per project: its name, with a GitHub link on the right).

No supporting text under settings ([principle 6](principles.md#principles)).

### Pokédex

<img src="media/pokedex-species.png" width="48%" alt="Pokédex species">

Home app bar: Tools (four squares) > Offline Pokédex; the same menu holds Browse Library (RomM) when it is set up. A top bar with Back, the title (number and name on a species) and the game select. List: search by name or number over a grid of cards (number, name, types), three across on 640 dp. Species: stats as labelled meters, types and abilities on the left; each evolution step with its methods on the right, species names tappable; regional forms switch with chips. Below both, level-up moves as rows (level, name, type chip; damage class, power, accuracy, PP), then TM/HM, egg and tutor moves folded; a row puts everything on one line from 520 dp. Type chips are filled with the battle cards' [type colours](bulbapedia.md#type-colours): the grey reader set in the dark theme, the paper set in the light one.

The panel tab shows the same content in one column (the list in two), with the game picker on top. Tapping a Pokémon's name or sprite in a Bulbapedia guide opens the panel on it; the reading position does not move.

## Handheld rules

- Test viewports (CSS px): 640x480 (Duo bottom, 4:3; 1280x960 at density 2.0) and ~832x468 (Duo top, 16:9; 1920x1080 at ~2.3), minus system bars. Passing = no content needs a second scroll area inside the reader and no control below 48dp.
- Guide pages are also checked at 720x720 and 412x915 by `packages/server/test/layout.test.ts`, which needs Chromium (`CHROMIUM_PATH`) and the gitignored fixtures (`scripts/capture-fixtures.sh`); it skips without them, including in CI.
- No sticky footers anywhere; bars overlay, they do not push.
- Soft keyboard: only input screens; use `visualViewport` to keep the focused result or hit visible.
- Prefer sheets/popovers anchored to the triggering button over full-screen dialogs.
- Avoid text selection side effects: `user-select: none` on chrome, allowed in the reader; `-webkit-touch-callout: none` on images except maps.
- Planned: keep the screen on while the reader is foreground.
- Brightness/battery: dark-first; reader "black" theme saves OLED power.

# WutDo: UI design

Target: Android (Capacitor + React/CSS) on dual-screen retro handhelds (Retroid Pocket Duo: 1920x1080 top, 1280x960 bottom; AYN Thor). The guide lives on one screen, short height, controller plus touch. Primary shapes are 4:3 to roughly square; 16:9 and vertical screens are supported extras. Current stand-in UI: `packages/web/src` (`App.tsx`, `Home.tsx`, `Reader.tsx`, `ReaderPanel.tsx`, `TextReader.tsx`, `styles.css`).

## 1. What we take from romm_sync

Source: `~/Documents/romm_sync/src/webui_static/` (`styles.css`, `index.html`, `app.js`). Taken: structure, surface model, motion. Not taken: palette (it is RomM's), ambient halos, hero, brand mark.

| Element | romm_sync pattern | Source | WutDo use |
|---|---|---|---|
| Tokens | One `:root` block, dark overrides via `[data-theme]`; semantic names (`--surface`, `--hairline`, `--text-dim`, `--chip-bg`, `--shadow-card/raised`) with tints for state | `styles.css` L4-L70 | Same layering, but named after M3 roles so dynamic color can overwrite them (section 3) |
| Surfaces | Translucent `--surface` + 1px hairline + `--radius: 14px`; big/repeated cards use opaque `--surface-flat` (no blur) | L5-8, L262-266 | Cards are flat tonal surfaces; hairline kept |
| Glass | `backdrop-filter: blur(20px) saturate(1.3)` only on the bar and menu panels (the only things content scrolls under), only on `(hover:hover) and (pointer:fine)`; touch gets a 94% opaque fill | L575-585 | Same rule: blur is a pointer-device nicety. On handhelds (touch/gamepad) every surface is opaque. Never blur over the reading area |
| Elevation | Two shadows only: card (1px + soft 24px) and raised (menus, modals, toasts) | L40-41, L65-66 | Keep two levels; tonal surface steps carry most hierarchy (M3), shadows only for overlays |
| Navigation | Desktop: sticky pill bar at top (`top:12px`, radius 22, height 60). Phone: same bar `position:fixed` at the bottom with safe-area insets. Secondary tools in a popover (desktop) / bottom sheet (phone, `max-height:75vh`) | L575-660, L757-830, `index.html` L22-45 | No navigation: home grid plus a FAB (section 4). The "tools in a popover/sheet" idea became the game menu sheet and the reader's side panel |
| Lists | Grouped `details.tree` rows (chevron rotates 90deg, hover = `--chip-bg`), game rows with cover, status chip on right; auto-fill card grids `minmax(168px,1fr)` | L318-330, L262-316 | Library game groups; search result rows |
| Search | Pill input 46px high, leading icon, clear button, focus ring = border color + 4px tint halo | L395-405 | Same field, 48dp high |
| Segmented control | Pill track `--chip-bg`, selected thumb `--surface-solid` + card shadow | L407-413 | Source picker (GameFAQs/Neoseeker/...), library filter |
| Chips/pills | `--chip-bg` fill, 12.5px/550 text, 999px radius; tinted variants for state | L100-106, L292-297 | Guide badges, format tags |
| Modal | Scrim, card radius 24, `max-height:92dvh`, scroll inside, page scroll locked | L497-507 | Dialogs; confirm-delete |
| Toast | Inverted (`--text` on `--bg`) pill, fades up | L667-673 | Snackbar |
| Motion | 0.15s hover lift, 0.2s chevron rotate, 0.25-0.35s `cubic-bezier(0.32,0.72,0,1)` for sheets/switch thumb, `prefers-reduced-motion` kills animation | L265, L326, L604, L664 | Same durations, M3 easing names (section 6) |
| States | Empty = dot + dim line (L253); loading = shimmer sweep + spinning ring (L1150-1153), busy button = progress fill gradient (L169-173); error = tinted notice with icon (L238-250) | as cited | Same three treatments, our tokens |
| Type | System UI stack 15px body, 700 headings with -0.02em tracking, mono for paths/code, `tabular-nums` for counts | L74, L95, L400 | M3 scale (section 3) |
| Responsive | Width media queries only (`640px`, `900px`, `1000px`); overflow handled with `vh` caps. No `orientation`/`max-height` queries, no landscape layout | grep of `@media` | Gap: we must design height-first (section 4) |

Takeaways to keep: one visual language for every surface, state shown through tints not new colors, blur as progressive enhancement, grouped collapsible lists, bottom-sheet for secondary controls.
Takeaways to avoid: the 60px floating top pill (eats 15-20% of a 360dp-high screen), hover-dependent affordances (tooltips, `translateY` lift), `<44px` controls (status chips are 24-34px), fixed bottom bars (steal height).

## 2. Principles

1. Reading area first. Everything else collapses, auto-hides, or moves to the side panel.
2. Height is the scarce axis. Budget in dp of vertical space, not width breakpoints.
3. Controller-parity: every action reachable by D-pad focus order; visible focus ring always on.
4. Faithful Material You: tonal surfaces, large radii, M3 color roles, Android 12+ dynamic color. Glass (blur + translucency) only on the bars and the side panel, the things content scrolls under. Low Performance Mode turns all of it off.
5. Targets >= 40dp visual with a 48dp hit area where space allows.
6. Settings carry labels, not explanations. No supporting text under a setting unless the label alone would mislead.

## 3. Tokens

### 3.1 Color: M3 roles generated from a seed

Every app color is an M3 role variable (`--md-primary`, `--md-on-primary`, `--md-primary-container`, `--md-secondary-container`,
`--md-surface`, `--md-surface-container-low/-/-high/-highest`, `--md-on-surface`, `--md-on-surface-variant`, `--md-outline`,
`--md-outline-variant`, ...). Components use roles only, never raw hex (except the reader tokens, 3.3, and game art).

Roles are generated at runtime with `@material/material-color-utilities` (`themeFromSourceColor(seed).palettes`), taking each role
as a tone of its tonal palette, exactly like Android:

| Role | Light tone | Dark tone |
|---|---|---|
| primary / on-primary | 40 / 100 | 80 / 20 |
| primary-container / on- | 90 / 10 | 30 / 90 |
| secondary(-container), tertiary(-container) | same as primary on their palettes | same |
| surface | 98 | 6 |
| surface-container lowest / low / - / high / highest | 100 / 96 / 94 / 92 / 90 | 4 / 10 / 12 / 17 / 22 |
| on-surface / on-surface-variant | 10 / 30 (neutral-variant) | 90 / 80 |
| outline / outline-variant | 50 / 80 | 60 / 30 |

Palettes (Settings > Color):
- **Material You (Dynamic)**, default. On Android 12+ the seed is the system accent (`DynamicColorPlugin`, `system_accent1_500`), so it
  follows the wallpaper. Elsewhere the fallback seed `#2a7f8f` (Lagoon).
- **Pastels**: Sage `#7fa38a`, Lavender `#a79bd6`, Sky `#7aaee0`, Rose `#e08fab`, Peach `#eba883`. The library enforces a minimum
  primary chroma, so buttons and the FAB are stronger than the seed swatch while surfaces stay soft. That is faithful M3; keep it.
- **Monochrome**, fixed light/dark: Paper (light, hue 100 chroma 3, surface tone 95, matches the reader's Paper), Grey (dark, chroma 0,
  surface tone 17), OLED Black (dark, chroma 0, surface tone 0 = `#000`).

Theme: Light / Dark / System for Dynamic and pastels; the monochromes fix their own. Verified: every palette, light and dark, keeps
text >= 4.5:1, including text on glass over pure white or black content.

### 3.2 Shape, glass, elevation, type

```css
--radius-s: 10px; --radius-m: 14px; --radius-l: 20px; --radius-xl: 28px; --radius-full: 999px;
--glass-a: 86%;                          /* bar/panel fill opacity; lower fails contrast over white/black content */
--glass-blur: blur(22px) saturate(1.5);
--shadow: 0 1px 3px rgb(0 0 0/.3), 0 8px 20px -6px rgb(0 0 0/.4);   /* FAB, panel, sheets only */
```

- Glass surface = `color-mix(in srgb, <surface role> var(--glass-a), transparent)` + `backdrop-filter: var(--glass-blur)`. Home header
  and reader bar use `surface-container`; the side panel uses `surface-container-low` over a 34% scrim.
- Home header: no outline, blends with the background (M3 has no layering there). A hairline variant is the alternative if it reads
  poorly on device. Reader bar and panel keep a hairline `outline-variant` edge at 70%.
- **Low Performance Mode** (`data-perf="low"` on `<html>`): `--glass-a: 100%`, `--glass-blur: none`, `--shadow: none`. The scrub bar scrolls only on release.
- Type: system UI font (Roboto on Android). Bar titles 16-17/600; labels 12.5/600 `on-surface-variant`; body 14-15; chips 12.
- Icons: Material Symbols Rounded, subset at build time. Reader side-panel button: `view_sidebar`.

### 3.3 Reader tokens

Reader backgrounds are neutral and independent of the palette: Paper `#f2f2ee` / `#1b1b1a`, Grey `#2d2f33` / `#e6e6e6`, OLED `#000` /
`#dcdcdc`. Only chrome takes the accent. `--reader-measure: 80ch`, `--reader-lh-mono: 1.35`, `--reader-lh-prose: 1.55`.

### 3.3.1 Pokémon type colors (Bulbapedia guides)
Base colors are Bulbapedia's type palette, shown at one lightness per reader background. Tweaks: on grey and black, Electric is less brown, Dark is purple-black and Normal is lighter; on light, Dark is darker.

Grey:

![Type colors on grey](media/bulbapedia-types-grey.png)

Black:

![Type colors on black](media/bulbapedia-types-black.png)

Light:

![Type colors on light](media/bulbapedia-types-light.png)

### 3.4 Selection controls

One style for every single choice, app-wide: **radio rows** (a rounded list on `surface-container-high`, 40dp rows, hairline
dividers, 20dp radio ring; the selected row fills `secondary-container`, ring and dot `primary`). Rows may carry a swatch or icon.
Short sets may lay out in 2-3 columns. No segmented pills. Booleans are M3 switches; numbers are a stepper (A- / value / A+) or a slider.

## 4. App shell and navigation

No navigation rail. Structure follows `docs/APP_GUIDING_PRINCIPLES.md`: the home screen is the game library; everything else hangs off it.

- **Home** (`Home.tsx`): title, game filter, "Hide finished", Tools menu and settings icon (top right); a one-line storage summary with a slim meter (turns `--warn` at 80%); a grid of game tiles; "+ Add Game" extended FAB (pill, `--md-primary-container`) bottom right. Tiles are filled cards, `minmax(280px, 1fr)`: 88dp wide 2:3 art on the left (the name when there is no art), then title (2 lines at most), platform and the logo of each guide site (`SourceIcon.tsx`), so every card is the same height. The app bar's sort button switches between Recent (last read) and A-Z; pinned games lead in both. Badges: pin (top left), finished check (finished tiles are dimmed), hub cloud (bottom right; a cloud with a down arrow when the hub has a newer copy, and the menu's Re-download becomes Update from hub). Tap = open the game's last-read guide at its saved position (no last guide: the most recent). Long-press or the 3-dot overflow (top right of the tile) = game menu. Controller X will call the same open-menu path (`menuKey` in `Home`).
- **Game menu** (`GameMenu.tsx`): bottom sheet titled with the game: Pin, Mark finished, Achievements, then Sync, Re-download, Upload to hub, Delete as a second group (two full-width rows on narrow screens) (confirm, with "Keep progress?" ticked: bookmarks, position and summaries return if the guide is downloaded again) as a row of buttons; its guides (tap opens at the saved position, "Last read" chip), with a Pokédex row under them for Pokémon games (Back returns to the menu); its bookmarks across all guides (tap opens the guide at that spot); its storage by part (guide text is left out, as each guide's row has its size), with a small Clear RAG search data icon under the Game Search Data size when it has any.
- **Add Game**: full screen under a top bar with Back; the search flow of 7.1. Tapping a saved guide opens it. Tapping an unsaved guide queues it and stays on the screen (the row shows queued / progress / failed, tap to retry); downloads run one at a time and add the game to home (art fetched in the background) without opening the reader. While the queue is busy the home FAB shows the guide, progress and "+N queued" and still goes to Add Game. A saved guide never opened is badged New (tile, menu row).
- **Settings**: full screen with a glass top bar, Back, and a Connection (wifi) button at the right (7.4).
- **Reader**: full-bleed. Top header, progress line and bottom bar hide on scroll down, return on scroll up or any tap on the text. Side options panel (right edge, by its button; overlays the text, locks page scroll while open): Display (brightness, background, text size, rewrap, page mode), Bookmarks (add at the current line, list, remove). Contents open from the floating bottom bar. Details in 7.2.
- **Achievements**: per game, a full screen opened from the game menu.
- Back = Android back / controller B, always one level up.
- Safe areas: pad with `env(safe-area-inset-*)`; handheld bezels are usually inset-free, but keep it.
- Height budget (dp, assuming a 360-540dp-high window; see open questions): app screens 100% minus a 56dp top app bar, which collapses on scroll (M3 "small, scroll-away"). No persistent bottom bars on any screen except the reader's own bar.
- Window classes: `>= 840dp` wide = two-pane where useful (search: list left, preview right); `< 840dp` = single pane. Media queries use both axes: `@media (max-height: 480px)` switches to compact density (rows 48dp instead of 56dp, 8dp paddings). `@media (orientation: portrait)` is not styled beyond not breaking.
- Dual screen: app opens on whichever screen it was launched; the reader never spans the hinge. A "reader on top screen, search/library on bottom" mode is out of scope for v1; layouts must not assume either screen exclusively (4:3 and 16:9 both work with the same rules).

### Input model

- All controls are `<button>`/native inputs with logical tab order; D-pad moves focus, A = click, B = back, shoulder buttons L/R = page up/down in the reader, Start = toggle reader bar. Mapped through key events (Android delivers gamepad keys as `Gamepad`/key events).
- `:focus-visible` ring always shown when the last input was a key/gamepad: `outline: var(--focus-ring); outline-offset: 2px`. Never remove outlines.
- Hover styles are optional extras, gated on `(hover: hover)`; touch never depends on them. Press state = `--state-press` overlay.

## 5. Components

- **Button** (label-large, height 48 / compact 40 with 48 hit area, radius full). Filled (`--md-primary`), tonal (`--md-secondary-container`), text (no fill, accent text), icon (48x48, radius full). One filled button per screen at most.
- **Card/row**: `--surface`, radius `--radius-md`, 1px `--hairline`, no resting shadow. Press = overlay, no `translateY` lift. Row min height 56dp (48 compact), 16dp horizontal padding.
- **Chip** (format badge, platform): label-medium, height 28, radius 8, `--surface-sel` fill; tinted variants only for state (`--accent-tint` for "top pick", `--md-secondary-container` for "finished"). Non-interactive chips are not focusable.
- **Selection**: radio rows (3.4).
- **Search field**: 48dp, radius full, `--md-surface-container-highest` fill, leading icon, clear button 48dp hit area, focus = 2px `--accent` border (no layout shift).
- **Sheet / dialog**: bottom sheets close by swiping down, tapping away or Back, with no close button (dialogs keep one). Dragging a bottom sheet up, or tapping its handle, expands it to nearly the whole screen; swiping down then shrinks it first. The paged reader's contents sheet slides out from behind its bottom bar. Sheet and panel motion is `transform`/`translate`/`opacity` only; anything else repaints every frame on device. Bottom sheet for the game menu; `--surface-raised` + `--glass` where blur is allowed, radius `--radius-lg` top corners, max height 70% of window with scroll inside, scrim `--md-scrim`. Dialogs max 560dp wide, max-height 92dvh, actions right aligned.
- **Snackbar**: bottom-center, inverse colors (`--text` on `--bg`), 4s, one action. Never covers the reader bar (sits above it, or at the bottom edge when bar is hidden).
- **Progress**: linear 4dp for downloads (determinate when known, `phase page 3/12 / images 4/20` label); button-embedded fill for re-download (romm_sync `.menu-action.busy` pattern).

### States

| State | Treatment |
|---|---|
| Empty | Centered icon (48dp, `--text-dim`), one title-medium line, one body line saying what to do, optional tonal button. E.g. library: "No saved guides yet. Open a guide and it is saved here." |
| Loading | Skeleton rows (shimmer `--surface-sel`, 1.2s, off under reduced motion) for lists; in-place progress text for slow sites ("first request to a site can take 10s+") |
| Error | Inline tinted notice (`--md-error-container`, icon, message, Retry tonal button). Never an alert dialog. Offline-but-saved guides stay openable and are marked with a "saved" chip |
| Offline | Thin 24dp strip under the app bar "Offline: showing saved guides"; search disabled with reason |
| Disabled | 38% opacity, still focusable if it explains why (tooltip as text row, not hover) |

## 6. Motion

- Durations: 120ms (state, press), 220ms (chip/segment/collapse), 320ms (sheet, bar hide/show, screen change).
- Screen transitions: screens grow out of and shrink back into what opened them. Drill-downs (Settings pages, RomM folders, Add Game's guide list) slide sideways (fade+12%). Popups fade and scale.
- Reader bar hide/show: translateY, 220ms `--ease-standard`. Page-scroll in the reader is instant (never animated; animation hurts reading on low-refresh handheld panels).
- `@media (prefers-reduced-motion: reduce)` and a Settings toggle ("Reduce motion") turn animations off, except that the reader's controls fade (120ms) instead of sliding. Anything dragged still follows the finger. Low Performance Mode keeps animations.

## 7. Screens

### 7.1 Search (Add Game)

Layout (16:9, ~960x540dp window, below the Add Game top bar):

```
 [source seg: GameFAQs | Neoseeker | ...]  [ search field............ ] [Go]
 --------------------------------------------------------------
 Games (left, 40%)                     | Guides for selected game (right, 60%)
  Chrono Trigger  SNES                 |  TOP PICKS
  Chrono Cross    PS1                  |   [ walkthrough title   author   size  badges ]  x3
                                       |  ALL GUIDES  (collapsed after top picks)
                                       |  Maps and images (n)  v
```

- Top row 56dp: source picker + search field in one line (saves a row). Field gets focus on screen open; on submit the soft keyboard closes so results are visible (keyboard eats ~50% of a short screen; keep results above `visualViewport`).
- Two-pane when width >= 840dp: games list left, guide list right. Selecting a game loads guides into the right pane, left stays. Single pane below that: guides replace the games list; back chevron returns (prototype behaviour: "← games").
- Top picks: 3 cards, `--accent-tint` leading bar (4dp), title-medium title + body-medium meta (`platform · author · size · format`), "Top pick" chip on the first only if ranked. Directly below, "All guides" list in compact rows. Maps and images are a collapsed disclosure row ("Maps and images (n)").
- Each guide row shows a "saved" check chip if in library; tap opens the reader; an unsaved guide is queued instead, with its progress in the row's meta line.
- Tap target = whole row (>= 56dp).

### 7.2 Guide reader (full bleed)

Goal: ~95% of window height is reading area when the bar is hidden; >= 88% when visible on a 360dp-high window.

**Reader bar** (`ReaderBar.tsx`, one component for text, paged and HTML guides):
- Single row, 48dp high (`--bar-h`), never wraps, over the content (overlay, not push) so showing/hiding does not reflow text or lose position. Glass (3.2) with a hairline bottom edge; 3dp progress track under it.
- Left to right: Back, title with the current section below it (ellipsis), reading percent, Find, Bookmark here, Options (`view_sidebar`).
- Auto-hide (reader-mode style, default): the bar slides away as soon as you scroll down into the text; scroll up or any tap on the text toggles it, like a media player. A 2dp progress hairline (reading position) at the top edge shows while the chrome is awake. Pinned (do not auto-hide) while Find is open. Setting: "Reader bar: auto-hide / always show / hide".
- Idle hide (OLED protection): after `chromeHideSec` (setting, default 10 s, Never allowed) without any input the header, the progress track and the panel hide, even without scrolling. Any input restores them; the touch that wakes them is not also a tap.
- Scrub bar (`ScrubBar.tsx`): a 28dp-wide touch strip on the edge opposite the options panel, with a 48dp thumb. It shows and hides with the bar and the idle hide (no timer of its own), except while held. Dragging anywhere on it scrolls; holding shows a bubble with the chapter name, "Chapter n of m" and the percent. Ticks mark the author's contents entries (text guides, and the page starts of a multi-page guide in scroll mode); other readers get the thumb and the percent only. A chapter start within 4px pulls the thumb onto it; there is no hard snap, so fine positioning inside a long chapter still works. Per move it only writes transforms and text from refs (no React state), and the readers' layout-reading position tracking waits until release. In Low Performance Mode the page does not follow the drag: only the thumb and bubble move, and the page jumps once on release (a cancelled drag stays where it was).
- On a controller (phase 4): L/R page up/down, D-pad up/down line-scroll, Y = find, X = options panel, Select = bookmark, Start = bar.
- Position is saved as a source line (existing `Position {line}`), survives rewrap, text size and bar toggles.

**Options panel** (`ReaderPanel.tsx`): 312dp wide, a card inset `--float` from the right edge (always right: on the left its button and the back button would trade places), glass on `surface-container-low`, `--radius-xl`, over a 34% scrim. The setting "Scrollbar side" moves only the scrub bar. Opened from the bar; slides in over the text and never changes the reading width. The page behind it cannot scroll (any open sheet, panel or lightbox locks it). Closes on idle, on Back, on Close, on a scrim tap and after picking a contents or bookmark entry. Icon tabs with an underline indicator: Display, Bookmarks, AI Content, and Pokédex for Pokémon games.
- Display: Background (radio rows with swatches), Text size (stepper), Brightness (slider + System), Rewrap (switch).
- Contents: the author's sections (text) or pages (multi-page, with the Pages / Scroll switch on top); current entry highlighted with `--accent-tint`; tap jumps.
- Bookmarks: "Bookmark here" at the current line, then the list (tap jumps, trash removes). Image guides have no bookmarks and no text size.
- Brightness is per screen and per app: a native plugin (`ScreenBrightnessPlugin.java`) sets the Activity window's `screenBrightness`, so it only touches the display the app is on, only while the app is in front. Leaving the reader or pausing the app restores the system value (`BRIGHTNESS_OVERRIDE_NONE`); returning reapplies it. A value of "System" sends no override. The slider is shown only in the Android app.

**Find**: replaces the title area in the bar with an input + "3 / 17" + prev/next (48dp); closes with B or X; matches `--reader-hit`, current `--reader-hit-cur`. Soft keyboard covers half the screen, so the text region scrolls to keep the current hit in the visible top half (`visualViewport`-aware).

**Text as authored (default)**: monospace, `--reader-lh-mono`, no wrap, `white-space: pre`. Default size auto-fits 80 columns to the reader width (existing `fitPx`: capped at `DEFAULT_FONT` and floored at 8px, the smallest size Android WebView draws). Horizontal pad 12dp. Larger sizes, or a width too narrow for 80 columns at 8px wrap lines under their own indentation instead of scrolling sideways. Text is never reflowed in this mode.

**Rewrap**: prose paragraphs in `--font-ui` at `--reader-lh-prose`, `max-width: var(--reader-measure)` (centered on wide screens); tables/dividers/ASCII art blocks (existing `pre` blocks) keep monospace on `--reader-code-bg` with `--radius-sm`, 8dp padding, shrunk to fit (existing `prePx`) with a floor of 10px, then horizontal scroll. A small "monospace" label is not needed; background marks them.

**HTML guides** (iframe, `HtmlFrame.tsx`): injected stylesheet maps theme tokens to the frame (`--reader-bg/fg/link`), forces `img{max-width:100%}`, tables scroll horizontally inside their own container, text size scales via `font-size` on the frame root. Same bar and the same Find. Paged (multi-page wiki) guides add a Pages / Scroll switch to the panel's Contents tab. In Pages mode a bottom bar as high as the header holds previous, the current section's name (opens the contents sheet) and next; it hides with the header and returns at the end of a page.

**Image maps**: viewer on `--reader-bg`, fit-to-screen by default (`object-fit: contain`), double-tap or pinch to zoom up to 6x with pan; `image-rendering: pixelated` at >= 2x (existing behavior in `styles.css`). Tap the image to toggle fit / 100% (the bar has no zoom button yet); caption is below the image in `label-medium`. Controller: left stick pans, L/R zoom out/in, A toggles fit/100%. Multi-image galleries: swipe or L2/R2 to step, "3 / 12" counter in the bar.

**Reading density rules**: no margins larger than 12dp at top/bottom, no section headings, no sticky footers; status (position, find count) only inside the bar or panel.

### 7.3 Home (game grid)

- Fixed glass header, 48dp, no outline: app icon + name, guide count, then filter (search icon), hide finished, settings. Only the grid
  scrolls, under the header; "+ Add Game" is an extended FAB (radius 18, `primary-container`) floating bottom right over the grid.
- Tiles: art with radius 16 and the name and platform/progress line below it; grey name tile when there is no art. Storage summary
  sits below the grid, not in the header.
- Art scraping, resume, menu, re-download and delete as before (section 4). Burn-in: header and FAB drift; idle dim veil.

### 7.4 Settings

Full screen under a top bar (Back, title). The root lists the pages; each page is cards with the section title in `primary`.
- Appearance: Appearance (Theme, Color), Performance (Low Performance Mode, Reduce motion), Reader (Background, Text size, Scrollbar side, Multi-page guides), Screen protection (hide controls after, dim after).
- Hub: connection (server URL, API key, pairing, device name, fetch mode, Test connection). In the web app: Log out.
- Integrations: Use Hub-Configured Credentials (not in the web app), then rows for two pages:
  - Metadata Providers: RomM and RetroAchievements accounts (not in the web app), and Artwork (RomM, libretro-thumbnails, RetroAchievements, Guide sites, in the order they are tried).
  - AI Providers: Use My Own AI Server (only while hub credentials are on and the hub has AI), the AI server and On this device (neither in the web app), an AI prompts row, and Advanced Management: a game card (art, game, guide, where, size) for each guide's search data in each store, with a sparkle-trash button.
- About: Library (storage by part; export, import; clear RAG search data, delete all), version and links, Attributions (one line per project: its name, with a GitHub link on the right).

No supporting text under settings (principle 6).

### 7.5 Pokédex

Home app bar: Tools (four squares) > Offline Pokédex; the same menu holds Browse Library (RomM) when it is set up. A top bar with Back, the title (number and name on a species) and the game select. List: search by name or number over a grid of cards (number, name, types), three across on 640 dp. Species: stats as labelled meters, types and abilities on the left; each evolution step with its methods on the right, species names tappable; regional forms switch with chips. Below both, level-up moves as rows (level, name, type chip; damage class, power, accuracy, PP), then TM/HM, egg and tutor moves folded; a row puts everything on one line from 520 dp. Type chips are filled with the battle cards' colours (3.3.1): the grey reader set in the dark theme, the paper set in the light one.

The panel tab shows the same content in one column (the list in two), with the game picker on top. Tapping a Pokémon's name or sprite in a Bulbapedia guide opens the panel on it; the reading position does not move.

## 8. Handheld-specific rules (checklist)

- Test viewports (CSS px): 640x480 (Duo bottom, 4:3; 1280x960 at density 2.0) and ~832x468 (Duo top, 16:9; 1920x1080 at ~2.3), minus system bars. Passing = no content needs a second scroll area inside the reader and no control below 48dp.
- Guide pages are also checked at 720x720 and 412x915 by `packages/server/test/layout.test.ts`, which needs Chromium (`CHROMIUM_PATH`) and the gitignored fixtures (`scripts/capture-fixtures.sh`); it skips without them, including in CI.
- No sticky footers anywhere; bars overlay, they do not push.
- Soft keyboard: only input screens; use `visualViewport` to keep the focused result or hit visible.
- Prefer sheets/popovers anchored to the triggering button over full-screen dialogs.
- Avoid text selection side effects: `user-select: none` on chrome, allowed in the reader; `-webkit-touch-callout: none` on images except maps.
- Keep screen on while the reader is foreground (optional setting, default on).
- Brightness/battery: dark-first; reader "black" theme saves OLED power.

## 9. Implementation notes (for later)

- Put tokens in `packages/web/src/theme.css`; replace the hardcoded hex in `styles.css` (`#0e0e10`, `#18181b`, `#8ab4ff`, `#6b5b00`, ...) with aliases. Component CSS references aliases only.
Replace emoji-ish glyphs (`★`, `←`) with an icon set (Material Symbols Rounded, subset; the project already needs no network at runtime).
- Dynamic color: Capacitor plugin returning the system tonal palette as the `--md-*` set; web build uses the fixed seed.

## 10. Decisions (2026-12-14)

- Style: Tonal Sage base (Material You) + glass bars and panel from Glass Night; Low Performance Mode removes the effects.
- Palettes: Material You dynamic (default), five pastels, Paper / Grey / OLED Black monochromes. Faithful M3 accent strength.
- Home header has no outline (a hairline variant is the fallback to try on device).
- Settings order: Appearance, Performance, then the rest; Connection behind a wifi icon. No explanatory text.
- Reader side-panel glyph: `view_sidebar`. Working name: WutDo.

- Duo CSS viewports measured via adb: bottom 640x480, top ~832x468. 80 mono columns fit the bottom screen at ~13px.
- Reader bar hides on scroll by default (reader mode); scroll up or tap brings it back (Start later, with the gamepad).
- Achievements and integration inputs ship as unwired placeholders.
- System monospace; bundle a font later only if ASCII art renders badly on a device.

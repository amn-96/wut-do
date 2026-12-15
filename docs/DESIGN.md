# Guide Shelf: UI design

Target: Android (Capacitor + React/CSS) on dual-screen retro handhelds (Retroid Pocket Duo: 1920x1080 top, 1280x960 bottom; AYN Thor). The guide lives on one landscape screen, 16:9 or 4:3, short height, controller plus touch. Portrait phones are not a target. Current stand-in UI: `packages/web/src` (`App.tsx`, `Reader.tsx`, `TextReader.tsx`, `Library.tsx`, `styles.css`).

## 1. What we take from romm_sync

Source: `~/Documents/romm_sync/src/webui_static/` (`styles.css`, `index.html`, `app.js`). Taken: structure, surface model, motion. Not taken: palette (it is RomM's), ambient halos, hero, brand mark.

| Element | romm_sync pattern | Source | Guide Shelf use |
|---|---|---|---|
| Tokens | One `:root` block, dark overrides via `[data-theme]`; semantic names (`--surface`, `--hairline`, `--text-dim`, `--chip-bg`, `--shadow-card/raised`) with tints for state | `styles.css` L4-L70 | Same layering, but named after M3 roles so dynamic color can overwrite them (section 3) |
| Surfaces | Translucent `--surface` + 1px hairline + `--radius: 14px`; big/repeated cards use opaque `--surface-flat` (no blur) | L5-8, L262-266 | Cards are flat tonal surfaces; hairline kept |
| Glass | `backdrop-filter: blur(20px) saturate(1.3)` only on the bar and menu panels (the only things content scrolls under), only on `(hover:hover) and (pointer:fine)`; touch gets a 94% opaque fill | L575-585 | Same rule: blur is a pointer-device nicety. On handhelds (touch/gamepad) every surface is opaque. Never blur over the reading area |
| Elevation | Two shadows only: card (1px + soft 24px) and raised (menus, modals, toasts) | L40-41, L65-66 | Keep two levels; tonal surface steps carry most hierarchy (M3), shadows only for overlays |
| Navigation | Desktop: sticky pill bar at top (`top:12px`, radius 22, height 60). Phone: same bar `position:fixed` at the bottom with safe-area insets. Secondary tools in a popover (desktop) / bottom sheet (phone, `max-height:75vh`) | L575-660, L757-830, `index.html` L22-45 | Replace with a navigation rail (section 4). Keep the "tools in a popover/sheet" idea for reader settings |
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

1. Reading area first. Everything else collapses, auto-hides, or moves to a side rail.
2. Height is the scarce axis. Budget in dp of vertical space, not width breakpoints.
3. Controller-parity: every action reachable by D-pad focus order; visible focus ring always on.
4. Restrained glass: tonal opaque surfaces by default, blur only on transient overlays that float over content.
5. Targets >= 48dp (rail items, list rows, bar buttons). Dense bar icons may be 40dp visual with a 48dp hit area.

## 3. Tokens (CSS custom properties)

Names follow M3 roles. On Android 12+ a small native hook (Capacitor plugin reading `system_accent1_*`/`neutral` tonal palette) writes the same `--md-*` values onto `:root` at startup, so dynamic color is a drop-in override of the fixed seed below. If the hook is unavailable (older Android, web), the seed values apply.

### 3.1 Fixed fallback palette (seed: warm amber `#D9A441`, "lamplit paper")

Chosen to be distinct from RomM violet, warm to suit long-form reading, and a book-ish tone rather than a tech blue. Dark is the default theme.

```css
:root {                                   /* dark (default) */
  color-scheme: dark;
  --md-primary:               #E9B85A;
  --md-on-primary:            #3F2E00;
  --md-primary-container:     #5A4300;
  --md-on-primary-container:  #FFDEA0;
  --md-secondary:             #B8C8B0;    /* sage: finished, secondary actions */
  --md-secondary-container:   #3B4A37;
  --md-on-secondary-container:#D4E5CB;
  --md-tertiary:              #9CCBD8;    /* cool contrast: search highlights, links */
  --md-tertiary-container:    #1F4D5A;
  --md-error:                 #FFB4A8;
  --md-error-container:       #5F1A12;

  --md-surface:               #131210;    /* app background */
  --md-surface-container-lowest: #0E0D0B;
  --md-surface-container-low: #1A1815;
  --md-surface-container:     #1F1D19;    /* cards, rail */
  --md-surface-container-high:#2A2722;    /* bars, menus, dialogs */
  --md-surface-container-highest:#34312B; /* selected row, input fill */
  --md-on-surface:            #E8E2D6;
  --md-on-surface-variant:    #BDB6A6;    /* secondary text, 7.6:1 on surface */
  --md-outline:               #8A8374;
  --md-outline-variant:       #4A463D;    /* hairlines */
  --md-scrim:                 rgba(0,0,0,.5);
}
:root[data-theme="light"] {
  color-scheme: light;
  --md-primary: #7A5900;  --md-on-primary: #FFFFFF;
  --md-primary-container: #FFDEA0;  --md-on-primary-container: #261900;
  --md-secondary: #53624F;  --md-secondary-container: #D6E8CE;  --md-on-secondary-container: #111F0E;
  --md-tertiary: #1F6678;  --md-tertiary-container: #BCEBFA;
  --md-error: #B3261E;  --md-error-container: #F9DEDC;
  --md-surface: #FBF6EC;
  --md-surface-container-lowest: #FFFFFF;  --md-surface-container-low: #F5EFE3;
  --md-surface-container: #EFE8DA;  --md-surface-container-high: #E8E0D0;  --md-surface-container-highest: #E0D8C7;
  --md-on-surface: #1D1B16;  --md-on-surface-variant: #4C473B;
  --md-outline: #7D7667;  --md-outline-variant: #CFC7B5;
}
```

### 3.2 Aliases used by components (never reference `--md-*` directly in components)

```css
:root {
  --bg: var(--md-surface);
  --surface: var(--md-surface-container);
  --surface-raised: var(--md-surface-container-high);
  --surface-sel: var(--md-surface-container-highest);
  --text: var(--md-on-surface);
  --text-dim: var(--md-on-surface-variant);
  --hairline: var(--md-outline-variant);
  --accent: var(--md-primary);
  --accent-tint: color-mix(in srgb, var(--md-primary) 14%, transparent);
  --state-hover: color-mix(in srgb, var(--md-on-surface) 8%, transparent);
  --state-press: color-mix(in srgb, var(--md-on-surface) 12%, transparent);
  --focus-ring: 3px solid var(--md-tertiary);        /* D-pad focus: thick, high contrast, offset 2px */
  --ok: var(--md-secondary);  --warn: #E0A33A;  --crit: var(--md-error);

  --radius-xs: 6px;  --radius-sm: 10px;  --radius-md: 14px;  --radius-lg: 20px;  --radius-full: 999px;
  --shadow-1: 0 1px 2px rgba(0,0,0,.4), 0 6px 18px -10px rgba(0,0,0,.6);      /* menus, snackbar */
  --shadow-2: 0 2px 8px rgba(0,0,0,.5), 0 20px 40px -18px rgba(0,0,0,.75);    /* dialogs */
  --glass: color-mix(in srgb, var(--md-surface-container-high) 82%, transparent);
  --glass-blur: blur(16px) saturate(1.2);
  --target: 48px;

  --space-1: 4px; --space-2: 8px; --space-3: 12px; --space-4: 16px; --space-5: 24px;
  --rail-w: 72px;                  /* 56 collapsed on 4:3 if needed */
  --bar-h: 44px;                   /* reader bar, visible state */

  --font-ui: system-ui, "Roboto Flex", Roboto, sans-serif;
  --font-mono: ui-monospace, "Roboto Mono", "Droid Sans Mono", Menlo, Consolas, monospace;
  --dur-short: 120ms; --dur-medium: 220ms; --dur-long: 320ms;
  --ease-standard: cubic-bezier(.2,0,0,1);
  --ease-emph-decel: cubic-bezier(.05,.7,.1,1);       /* things entering */
  --ease-emph-accel: cubic-bezier(.3,0,.8,.15);       /* things leaving */
}
```

Contrast checks (dark): `--text` on `--bg` 14.5:1; `--text-dim` on `--surface` 8.3:1; `--accent` on `--bg` 10.2:1; `--md-on-primary` on `--md-primary` 7.2:1. Re-verify when dynamic color is applied; if a dynamic text pair falls below 7:1 for reader text, the reader uses its own tokens (3.4).

### 3.3 Dynamic color rule

Only M3 roles are overridden by the system palette. The reader surface tokens (3.4) are derived from `--md-surface`/`--md-on-surface` but clamp luminance so body text stays >= 10:1. The fixed `--warn` stays fixed.

Color is user-selectable, as in most Android apps: Settings > Theme offers "Dynamic (wallpaper)" on Android 12+ plus a few preset seeds (amber default, blue-grey, green, rose, violet). Picking a preset regenerates the `--md-*` primary/secondary/tertiary roles from that seed; the reader tokens keep their contrast clamp.

### 3.4 Reader tokens

```css
:root {
  --reader-bg: var(--md-surface-container-lowest);   /* darker than app chrome so bars float above it */
  --reader-fg: var(--md-on-surface);
  --reader-dim: var(--md-on-surface-variant);        /* separators, line gutters, kept-block frames */
  --reader-code-bg: var(--md-surface-container-low);
  --reader-hit: color-mix(in srgb, var(--md-tertiary) 35%, transparent);
  --reader-hit-cur: var(--md-primary);               /* current find hit, text uses --md-on-primary */
  --reader-link: var(--md-tertiary);
  --reader-measure: 80ch;                            /* max prose line length in rewrap mode */
  --reader-lh-mono: 1.35;  --reader-lh-prose: 1.55;
}
:root[data-reader="paper"] { --reader-bg: #F7F3EA; --reader-fg: #1D1B16; /* ... */ }
:root[data-reader="oled"]  { --reader-bg: #000; --reader-fg: #DCDCDC; }          /* OLED handhelds; grey (#2D2F33 on #E3E3E3) is the :root default */
```

Three reader themes (Paper / Grey / OLED Black) are per-device, independent of app theme.

### 3.5 Type scale (M3, tightened for short screens)

| Role | size/line | weight | use |
|---|---|---|---|
| title-large | 22/28 | 500 | screen titles, game name in library group |
| title-medium | 16/24 | 500 | result rows, reader bar title |
| body-large | 16/24 | 400 | list secondary lines, settings |
| body-medium | 14/20 | 400 | metadata |
| label-large | 14/20 | 500 | buttons, tabs |
| label-medium | 12/16 | 500 | chips, rail labels |
| reader-mono | 12-24px, user-set, default fits 80 cols | 400 | text as authored; `--font-mono`; `font-variant-ligatures: none` (ASCII art must not ligate) |
| reader-prose | 14-26px, default 17 (`DEFAULT_FONT`) | 400 | rewrap prose, HTML guides; `--font-ui`, `max-width: var(--reader-measure)`, `text-wrap: pretty` |

Chrome type never scales with reader text size. Respect Android system font scale for chrome (rem units), clamp at 1.3 so the rail stays usable.

## 4. App shell and navigation

No navigation rail. Structure follows `docs/APP_GUIDING_PRINCIPLES.md`: the home screen is the game library; everything else hangs off it.

- **Home**: grid of offline games with title art (scraped from the guide's site; fallback = game name on a grey tile). Settings icon top right. "+ Add Game" extended FAB (pill) bottom right opens the search flow. Tap a game = open its reader at the last position. Long-press / overflow / controller X = game menu (guides, bookmarks to jump straight in, mark finished, re-download, export, delete).
- **Add Game**: full-screen search (source, query, results, top-3 picks, full list); saving a guide adds the game to home. Back returns home.
- **Reader**: full-bleed. Top header hides on scroll down, returns on scroll up. Side options panel (left or right per setting, pinnable, hides on scroll): text size, rewrap, background (Paper / Grey / OLED Black), brightness, contents, bookmarks.
- **Achievements**: per game (game menu / reader panel), placeholder until the integration ships.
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
- **Segmented control**: height 40 in a 48 hit area; selected = `--md-secondary-container` with check icon.
- **Search field**: 48dp, radius full, `--md-surface-container-highest` fill, leading icon, clear button 48dp hit area, focus = 2px `--accent` border (no layout shift).
- **Sheet / dialog**: bottom sheet only in the reader (settings, contents); `--surface-raised` + `--glass` where blur is allowed, radius `--radius-lg` top corners, max height 70% of window with scroll inside, scrim `--md-scrim`. Dialogs max 560dp wide, max-height 92dvh, actions right aligned.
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
- Screen transitions: shared-axis horizontal fade+8% slide, 220ms. List -> reader: fade through, no zoom (avoids repaint of a big text surface).
- Reader bar hide/show: translateY, 220ms `--ease-standard`. Page-scroll in the reader is instant (never animated; animation hurts reading on low-refresh handheld panels).
- `@media (prefers-reduced-motion: reduce)` and a Settings toggle ("Reduce motion") disable all but opacity changes.

## 7. Screens

Section 4 supersedes the rail-era layouts below where they conflict (search is the Add Game flow, library is home, reader options live in the side panel).

### 7.1 Search (rail: Search)

Layout (16:9, ~960x540dp window minus 72 rail):

```
 rail | [source seg: GameFAQs | Neoseeker | ...]  [ search field............ ] [Go]
      | --------------------------------------------------------------
      | Games (left, 40%)                     | Guides for selected game (right, 60%)
      |  Chrono Trigger  SNES                 |  TOP PICKS
      |  Chrono Cross    PS1                  |   [ walkthrough title   author   size  badges ]  x3
      |                                       |  ALL GUIDES  (collapsed after top picks)
      |                                       |  Maps and images (n)  v
```

- Top row 56dp: source segmented control + search field in one line (saves a row). Field gets focus on screen open; on submit the soft keyboard closes so results are visible (keyboard eats ~50% of a short screen; keep results above `visualViewport`).
- Two-pane when width >= 840dp: games list left, guide list right. Selecting a game loads guides into the right pane, left stays. Single pane below that: guides replace the games list; back chevron returns (prototype behaviour: "← games").
- Top picks: 3 cards, `--accent-tint` leading bar (4dp), title-medium title + body-medium meta (`platform · author · size · format`), "Top pick" chip on the first only if ranked. Directly below, "All guides" list in compact rows. Maps and images are a collapsed disclosure row ("Maps and images (n)").
- Each guide row shows a "saved" check chip if in library; tap opens reader (downloads first with progress row in place of the row's meta line).
- Tap target = whole row (>= 56dp).

### 7.2 Guide reader (full bleed, rail hidden)

Goal: ~95% of window height is reading area when the bar is hidden; >= 88% when visible on a 360dp-high window.

**Reader bar** (replaces the prototype's wrapping `.reader-bar` and `select`s):
- Single row, 44dp high (`--bar-h`), never wraps, over the content (overlay, not push) so showing/hiding does not reflow text or lose position. Background `--glass` with blur where `(hover:hover) and (pointer:fine)`, else `--md-surface-container-high` at 94% (romm_sync pattern, L575-585). Bottom hairline.
- Left to right: Back, title (ellipsis, title-medium), then icon buttons (48dp hit areas, 40dp visuals, 4dp gaps): Contents, Find, Rewrap (toggle, shown for text guides only), Text size (opens popover with A-/slider/A+ and mono/prose family), Bookmark (tap = toggle at current line, long-press = list), More (reader theme, page mode, keep screen on, share).
- Auto-hide (reader-mode style, default): the bar slides away as soon as you scroll down into the text; tap the center third of the text, Start button, or scroll-up gesture reveals it; a 2dp progress hairline (reading position) stays visible at the top edge when hidden. Pinned (do not auto-hide) while Find or a popover is open. Setting: "Reader bar: auto-hide / always show / hide".
- On a controller: L/R page up/down, D-pad up/down line-scroll, Y = find, X = contents, Select = bookmark, Start = bar.
- Position is saved as a source line (existing `Position {line}`), survives rewrap, text size and bar toggles.

**Find**: replaces the title area in the bar with an input + "3 / 17" + prev/next (48dp); closes with B or X; matches `--reader-hit`, current `--reader-hit-cur`. Soft keyboard covers half the screen, so the text region scrolls to keep the current hit in the visible top half (`visualViewport`-aware).

**Contents**: bottom sheet (max 70% height), list of the author's own sections, current section highlighted with `--accent-tint`, tap jumps and closes. Replaces the native `<select>`. In 16:9 the sheet may dock to the right as a 320dp side panel instead of covering text.

**Text as authored (default)**: monospace, `--reader-lh-mono`, no wrap, `white-space: pre`. Default size auto-fits 80 columns to the reader width (existing `fitPx`: capped at `DEFAULT_FONT` and floored at 7px; raise the floor to 10px on handhelds, below which horizontal scroll is preferred to unreadable text). Horizontal pad 12dp. Larger sizes scroll sideways; show a thin horizontal scroll indicator. Text is never reflowed in this mode.

**Rewrap**: prose paragraphs in `--font-ui` at `--reader-lh-prose`, `max-width: var(--reader-measure)` (centered on wide screens); tables/dividers/ASCII art blocks (existing `pre` blocks) keep monospace on `--reader-code-bg` with `--radius-sm`, 8dp padding, shrunk to fit (existing `prePx`) with a floor of 10px, then horizontal scroll. A small "monospace" label is not needed; background marks them.

**HTML guides** (iframe, `HtmlFrame.tsx`): injected stylesheet maps theme tokens to the frame (`--reader-bg/fg/link`), forces `img{max-width:100%}`, tables scroll horizontally inside their own container, text size scales via `font-size` on the frame root. Same bar and the same Find. Paged (multi-page wiki) guides add a compact page selector inside Contents, and next/previous page buttons at the end of the page (48dp, tonal).

**Image maps**: viewer on `--reader-bg`, fit-to-screen by default (`object-fit: contain`), double-tap or pinch to zoom up to 6x with pan; `image-rendering: pixelated` at >= 2x (existing behavior in `styles.css`). Bar shows Zoom fit / 100% toggle, caption is below the image in `label-medium` and hides with the bar. Controller: left stick pans, L/R zoom out/in, A toggles fit/100%. Multi-image galleries: swipe or L2/R2 to step, "3 / 12" counter in the bar.

**Reading density rules**: no margins larger than 12dp at top/bottom, no section headings, no sticky footers; status (position, find count) only inside the bar.

### 7.3 Library (rail: Library)

```
 rail | Library     [filter field]  [hide finished]        12 guides, 48 MB  [storage bar]
      | ---------------------------------------------------------------
      | * Chrono Trigger        SNES · GameFAQs    [finished]   v
      |     Walkthrough  by ...   1.2 MB  read 3 Dec  2 bookmarks   [re-download][delete]
      | o Final Fantasy VI ...
```

- Header: title-large + search/filter field (48dp) + "Hide finished" switch. Storage summary becomes a slim 4dp bar with "48 MB of 2.1 GB (2%)" and a protected/unprotected indicator; at >= 80% the bar turns `--warn` and a dismissible notice lists deletion candidates (biggest, least recently read, unpinned). Nothing deleted automatically (existing behavior).
- Groups: collapsible per game (romm_sync `details.tree` pattern: chevron rotate 220ms, row hover/press `--state-*`). Header row 56dp: pin star (48dp hit), game title (title-medium), platform/source chips, "finished" chip, guide count. Pinned groups first (with a pin icon), then most recently read. Finished groups dimmed to 60% text, collapsed.
- Guide row (inside group, 56dp): title, one meta line (`author · size · read/saved date · n bookmarks`), trailing overflow menu (48dp: Re-download, Mark finished/unfinished on the group, Delete). Prefer the overflow menu over two inline text buttons (prototype) to keep rows from wrapping at small widths. Whole row opens the guide at the saved position ("Resume" shown as a small progress hairline at the row bottom).
- Re-download: row meta line becomes a progress line (`page 3/12`), saved copy stays until the new one is complete (existing).
- Delete: snackbar with Undo for single guide (soft delete for 5s); a confirm dialog only for "Delete all" (Settings).
- Empty: see states table.
- Long press / controller Y on a row = multi-select mode (checkbox leading) for bulk delete.

### 7.4 Settings (rail: Settings)

Single scrolling column, max width 640dp centered, grouped by section header (title-medium, `--text-dim`). Row = 56dp+ with title, supporting text, trailing control. Sections:
1. Reading: Text size (slider with live mono preview), Reader theme (Paper / Grey / OLED Black), Reader bar behavior, Keep screen on, Default view (as authored / rewrap), Multi-page guides (contents / all in one scroll), Reduce motion.
2. Theme: Dark / Light / System; Color: Dynamic (Android 12+) or a preset seed (section 3.3).
3. Library: storage use, "Delete all saved guides" (destructive text button, confirm dialog), Persist storage.
4. Sources and server: Server URL, per-source status.
5. Integrations (collapsed, advanced; placeholders in v1, not wired up): AI endpoint, RetroAchievements keys (password fields; keys move to Keystore on Android per `docs/ARCHITECTURE.md`).
6. About.

Text fields use outlined variant (visible 1px outline, 2px accent focus), 56dp high.

## 8. Handheld-specific rules (checklist)

- Test viewports (CSS px): 640x480 (Duo bottom, 4:3; 1280x960 at density 2.0) and ~832x468 (Duo top, 16:9; 1920x1080 at ~2.3), minus system bars. Passing = no content needs a second scroll area inside the reader and no control below 48dp.
- No sticky footers anywhere; bars overlay, they do not push.
- Soft keyboard: only input screens; use `visualViewport` to keep the focused result or hit visible.
- Prefer sheets/popovers anchored to the triggering button over full-screen dialogs.
- Avoid text selection side effects: `user-select: none` on chrome, allowed in the reader; `-webkit-touch-callout: none` on images except maps.
- Keep screen on while the reader is foreground (optional setting, default on).
- Brightness/battery: dark-first; reader "black" theme saves OLED power.

## 9. Implementation notes (for later)

- Put tokens in `packages/web/src/theme.css`; replace the hardcoded hex in `styles.css` (`#0e0e10`, `#18181b`, `#8ab4ff`, `#6b5b00`, ...) with aliases. Component CSS references aliases only.
- Replace native `<select>` for contents and top nav text buttons with the sheet/rail components. Replace emoji-ish glyphs (`★`, `←`) with an icon set (Material Symbols Rounded, subset; the project already needs no network at runtime).
- Reader bar: single component with `visible` state, shared by Text, Paged and HTML readers (today each builds its own `.reader-bar` plus `controls` prop).
- Dynamic color: Capacitor plugin returning the system tonal palette as the `--md-*` set; web build uses the fixed seed.

## 10. Decisions (2026-12-14)

- Duo CSS viewports measured via adb: bottom 640x480, top ~832x468. 80 mono columns fit the bottom screen at ~13px.
- Reader bar hides on scroll by default (reader mode); scroll up, tap or Start brings it back.
- Achievements and integration inputs ship as unwired placeholders.
- Color: user picks Dynamic or a preset seed; amber is the default.
- System monospace; bundle a font later only if ASCII art renders badly on a device.

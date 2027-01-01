# Tokens, components and motion

## Tokens

### Color: M3 roles generated from a seed

Every app color is an M3 role variable (`--md-primary`, `--md-on-primary`, `--md-primary-container`, `--md-secondary-container`,
`--md-surface`, `--md-surface-container-low/-/-high/-highest`, `--md-on-surface`, `--md-on-surface-variant`, `--md-outline`,
`--md-outline-variant`, ...). Components use roles only, never raw hex (except the [reader tokens](#reader-tokens) and game art).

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

### Shape, glass, elevation, type

```css
--radius-xs: 6px; --radius-sm: 10px; --radius-md: 14px; --radius-lg: 20px; --radius-xl: 28px; --radius-full: 999px;
--glass-a: 86%;                          /* bar/panel fill opacity; lower fails contrast over white/black content */
--glass-blur: blur(22px) saturate(1.5);
--shadow: 0 1px 3px rgb(0 0 0/.3), 0 8px 20px -6px rgb(0 0 0/.4);   /* FAB, panel, sheets only */
```

- Glass surface = `color-mix(in srgb, <surface role> var(--glass-a), transparent)` + `backdrop-filter: var(--glass-blur)`. Home header
  and reader bar use `surface-container`; the side panel uses `surface-container-low` over a 34% scrim.
- Home header: no outline, blends with the background (M3 has no layering there). A hairline variant is the alternative if it reads
  poorly on device. Reader bar and panel keep a hairline `outline-variant` edge at 70%.
- **Low Performance Mode** (`data-perf="low"` on `<html>`): `--glass-a: 100%`, `--glass-blur: none`, `--shadow: none`. The scrub bar scrolls only on release.
- Type: system UI font (Roboto on Android) and system monospace; bundle a mono only if ASCII art renders badly on a device. Bar titles 16-17/600; labels 12.5/600 `on-surface-variant`; body 14-15; chips 12.
- Icons: Material Symbols Rounded, subset at build time. Reader side-panel button: `view_sidebar`.

### Reader tokens

Reader backgrounds are neutral and independent of the palette: Paper `#f2f2ee` / `#1b1b1a`, Grey `#2d2f33` / `#e6e6e6`, OLED `#000` /
`#dcdcdc`. Only chrome takes the accent. `--reader-measure: 80ch`, `--reader-lh-mono: 1.35`, `--reader-lh-prose: 1.55`.

### Selection controls

Short sets are **radio rows** (`Choice`): a rounded list, 40dp rows, the selected row filled `secondary-container`, optionally in 2-3 columns. Longer lists, and tight places such as the side panel, use an M3 dropdown (`Select`). No segmented pills. Booleans are M3 switches; numbers are a stepper or a slider.

## Components

- **Button** (label-large, height 48 / compact 40 with 48 hit area, radius full). Filled (`--md-primary`), tonal (`--md-secondary-container`), text (no fill, accent text), icon (48x48, radius full). One filled button per screen at most.
- **Card/row**: `--surface`, radius `--radius-md`, 1px `--hairline`, no resting shadow. Press = overlay, no `translateY` lift. Row min height 56dp (48 compact), 16dp horizontal padding.
- **Chip** (format badge, platform): label-medium, height 28, radius 8, `--surface-sel` fill; tinted variants only for state (`--accent-tint` for "top pick", `--md-secondary-container` for "finished"). Non-interactive chips are not focusable.
- **Selection**: see [Selection controls](#selection-controls).
- **Search field**: 48dp, radius full, `--md-surface-container-highest` fill, leading icon, clear button 48dp hit area, focus = 2px `--accent` border (no layout shift).
- **Sheet / dialog**: bottom sheets close by swiping down, tapping away or Back, with no close button (dialogs keep one). Dragging a bottom sheet up, or tapping its handle, expands it to nearly the whole screen; swiping down then shrinks it first. The paged reader's contents sheet slides out from behind its bottom bar. Sheet and panel motion is `transform`/`translate`/`opacity` only; anything else repaints every frame on device. The one exception is a sheet with a floating chip (AI summary and search), which closes into the chip and reopens from it as a `clip-path` circle. Bottom sheet for the game menu; `--surface-raised` + `--glass` where blur is allowed, radius `--radius-lg` top corners, max height 70% of window with scroll inside, scrim `--md-scrim`. Dialogs max 560dp wide, max-height 92dvh, actions right aligned.
- **Snackbar**: bottom-center, inverse colors (`--text` on `--bg`), 4s, one action. Never covers the reader bar (sits above it, or at the bottom edge when bar is hidden).
- **Progress**: linear 4dp for downloads (determinate when known, `phase page 3/12 / images 4/20` label); button-embedded fill for re-download (romm_sync `.menu-action.busy` pattern).

### States

| State | Treatment |
|---|---|
| Empty | Centered icon (48dp, `--text-dim`), one title-medium line, one body line saying what to do, optional tonal button. E.g. library: "No saved guides yet. Open a guide and it is saved here." |
| Loading | Skeleton rows (shimmer `--surface-sel`, 1.2s, off under reduced motion) for lists; in-place progress text for slow sites ("first request to a site can take 10s+") |
| Error | Inline tinted notice (`--md-error-container`, icon, message, Retry tonal button). Never an alert dialog. Offline-but-saved guides stay openable and are marked with a "saved" chip |
| Disabled | 38% opacity, still focusable if it explains why (tooltip as text row, not hover) |

## Motion

- Durations: 120ms (state, press), 220ms (chip/segment/collapse), 320ms (sheet, bar hide/show, screen change).
- Screen transitions: screens grow out of and shrink back into what opened them. Drill-downs (Settings pages, RomM folders, Add Game's guide list) slide sideways (fade+12%). Popups fade and scale.
- Reader bar hide/show: translateY, 220ms `--ease-standard`. Page-scroll in the reader is instant (never animated; animation hurts reading on low-refresh handheld panels).
- `@media (prefers-reduced-motion: reduce)` and a Settings toggle ("Reduce motion") turn animations off, except that the reader's controls fade (120ms) instead of sliding. Anything dragged still follows the finger. Low Performance Mode keeps animations.

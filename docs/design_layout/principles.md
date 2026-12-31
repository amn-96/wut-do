# Design direction and product principles

The UI is Material You with the structure and surface model of `romm_sync`, built for short landscape handheld screens.

**Taken from romm_sync:**
- One token block with semantic names; state shown through tints, not new colours.
- Flat card surfaces with a hairline edge and two shadow levels.
- Glass only on the things content scrolls under.
- Grouped collapsible lists, bottom sheets for secondary controls, pill search field.
- Short motion, and one treatment each for empty, loading and error.

**From Material You:** M3 colour roles generated from a seed (dynamic on Android 12+), large radii, FAB, switches.

**Left behind:** romm_sync's palette and branding, its floating top navigation, hover-only affordances, controls under 44px and fixed bottom bars.

## Principles

1. Reading area first: everything else collapses, auto-hides or moves to the side panel.
2. Height is the scarce axis. Budget vertical space, not width breakpoints.
3. Every action must be reachable by D-pad focus order, with a visible focus ring.
4. Faithful Material You. Blur only on bars and the side panel; Low Performance Mode turns it off.
5. Targets are at least 40dp visual with a 48dp hit area where space allows.
6. Settings carry labels, not explanations.
7. OLED burn-in protection: nothing bright stays still. Chrome auto-hides, static UI drifts, and the screen dims when idle.

## Product

- Home is the library of offline games, with box art; "+ Add Game" bottom right, settings top right.
- Tapping a game resumes its guide where you left off. The game menu reaches its guides and bookmarks.
- The reader is the main surface: text size, rewrap, background, brightness (that screen, this app only), bookmarks and the author's contents.
- Each game is one object holding its guides, reading state, art and achievements, with backup and restore that never include credentials.
- Sources are self-contained modules, so adding one needs little wiring.
- The app works without a hub where on-device fetching allows. The hub is the reliable path, and hosts the heavier extras.
- RomM and RetroAchievements are optional conveniences.

## Planned

- Gamepad navigation with button glyphs and hotkeys (Y settings, X options).
- Right-stick scrolling of the bottom screen while a game runs on top; feasibility on Android is unproven.

Since this app is more complex than my usual efforts, I'm gonna begin drafting an app spec to build to.

Here's a start, please add it to a new file "global_spec.md":
The app is designed front and center around walkthrough reading. The UI should be minimal around the content and follow Material You guidelines and the design spec for elements.

## Main App

A listing of all offline available games with rich game title art where available. The "+ Add Game" button should be on the bottom right as a pill (material you-style), settings top right.

(integration): retroachievements to track individual game progress
(integration): RomM server -- you can scroll through your list of games and selecting one will automatically trigger a search for it. This is a convenience. If romm is available, it can be used to pull artwork. Otherwise artwork is scraped from the guide's site; fallback is the game's name on a grey tile. 

The reader is the main interface for guide contents. It's immediately triggered upon tapping on a game in the home screen. This should remember your position on an existing offline game. 

### UI (Reader and General app)

- header that disappears upon scrolling down and reappears on scrolling up. This is as per standard mobile app design practices. 
- options dropdown along the left or right side (user-configurable). This will be the container for all reader options like text size up and down, "Rewrap" to try and make the text nicer etc, background colors etc. This also gets moved off-screen while scrolling but may be pinned. I take the side mount here because it's near the user's fingers on a handheld gaming device. 
- Starting background colors: Paper (off-white), Grey, OLED Black. OLED black text should be slightly off-white to lessen eye strain. 
- bookmark feature: Tag a particular line and have a bookmarks list in the reader's side options panel to jump to points in the guide.
- table of contents: if guide has chapters, attempt to parse them and generate a table of contents also accessible from the side options panel
- Use material you principles and smooth animations throughout

### UX

Gamepad navigation must be supported throughout the app with generic svg glyphs for controller buttons. Hotkeys to jump to common areas: "Y" for settings, "X" for options on the currently selected game or to show the options within the reader. 

On the home screen, long-pressing a game (or tapping its 3-dot overflow, or pressing controller X while it is selected) opens a game menu that includes its bookmark list, so you can jump straight to a bookmarked point from home.

Deferred: right stick scrolling on the bottom screen independent of the top screen app (only when the top screen app does not use the right stick). Revisit after the basic functions are done; feasibility on Android is unproven.

For images in html guides like zelda dungeon, allow tapping to open them large on top of the text and pinch/double tap to zoom, one finger navigation to pan (typical touch screen image controls).

OLED burn-in protection: these handhelds use OLED panels and a guide can sit on screen for hours next to a game. No bright element may stay static for long: reader chrome (header, side panel, progress bar) auto-hides after inactivity, static UI drifts by a few pixels over time, and the screen dims after a configurable idle period (any input restores it). Dark backgrounds avoid pure-white large areas.

In the reader, options should include a screen brightness applying only to the screen that the reader is on, only within the game companion app (like an ebook reader).


## Sources and Content

### Guide Sources

Support for Gamefaqs, Neoseeker, and ZeldaDungeon to start. Sources should be easily portable modules for which additional ones can be wired in simply with minimal boilerplate. 

### Paired Scraping Hub

An optional self-hosted companion server ("hub"), shipped as a Docker app. The app is given the hub's URL and an API key; when paired, it fetches through the hub exactly as the prototype does with the dev server (real Chromium for Cloudflare sites, per-host rate limiting, caching). The app must still work without a hub where on-device fetching allows; the hub is the reliable path and the fallback.

- Hardened so it is reasonable to expose publicly: long random API keys (generated on the hub, entered or scanned into the app, revocable), every endpoint authenticated, fetches limited to the allowlisted guide/image hosts, rate limits, HTTPS expected (behind the user's reverse proxy).
- Hosts the heavier optional features: yt-dlp for offline walkthrough videos, and the local AI integration (an OpenAI-compatible endpoint such as a local model), so the app never needs those on device.
- Pairing is set up in Settings; credentials are stored securely on device and never included in backups.

### Content Backend

Each saved guide should be kept in persistent storage. The specific format is a WIP but the final product should allow each game as its own "object" with fields for the content, bookmarks, artwork, metadata, retroachievements tracking etc. all attached to that game. The offline stored data does NOT need to be user-browsable on the filesystem. It DOES need to have backup and restore functionality per game and must thus be serializable and support import/export (a full app data state sans any login credentials should be possible to backup and restore).

## Settings

Largely TBD, but clustered around the main functions:
- default reader settings
- credentials for integrations
- source search order, enable, disables...
- if we do a lot of animations, a reduced motion function




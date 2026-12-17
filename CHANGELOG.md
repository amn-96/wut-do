# Changelog

Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The release workflow uses the section matching `VERSION` as the release notes, so add the section in the same commit that bumps `VERSION`.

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

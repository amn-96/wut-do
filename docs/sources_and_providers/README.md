# Sources and providers

One folder per guide site under `packages/core/src/providers/<site>/` holds its scraping and rendering quirks. Each implements `GuideProvider { searchGames, listGuides, fetchGuide }` (`core/src/types.ts`) and returns the same content types, so the app only talks to the content layer. A new site is a new folder plus one line in `createProviders` (`core/src/index.ts`).

| Source | Notes |
|---|---|
| GameFAQs | [gamefaqs.md](gamefaqs.md) |
| Neoseeker | [neoseeker.md](neoseeker.md) |
| Zelda Dungeon | [zelda_dungeon.md](zelda_dungeon.md) |
| Steam Community | [steam.md](steam.md) |
| Bulbapedia | [bulbapedia.md](bulbapedia.md) |
| Pixel Guides | [pixelguides.md](pixelguides.md) |

- How pages are fetched: [fetching.md](fetching.md).
- Not guide sites: [RomM and box art](romm_and_box_art.md), [Pokédex](pokedex.md). RetroAchievements supplies achievements through its API with the user's key.
- YouTube: the hub has `/media/resolve` (yt-dlp), which is not in the image or wired into the app.
- [Third-party code and data](third_party.md).

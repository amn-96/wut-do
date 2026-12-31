# RomM and box art

## Box art

`ContentService` takes art sources (find + its own HTTP client), tried in `ART_SOURCES` order, the ones needing a key first: RomM (`coverArt`, saved as `source: 'cover'`),
SteamGridDB (`steamGridArt`), RetroAchievements (`fallbackArt`), libretro-thumbnails (`libretroArt`), then the guide site's own (saved without a `source`). Art is
replaced only by a source above its own, including art already in the library. Home runs `ensureArt` once per game per session, one at a time, with a spinner on the tile. A hub guide of a saved game shows that game's art; others get covers from the same sources (`hubCover`), kept and replaced by the same rule. Art is kept as one WebP at most 512 px high (`shrinkArt`, ~40 KB against ~400 KB fetched);
art saved full size by an older version is converted the next time home shows it.
Safari cannot write WebP from a canvas, so there covers are JPEG and platform logos PNG. Those covers are saved, as is the hub's last archive list, so "Available on the Hub" shows before the hub answers and, greyed, while it cannot be reached.
The list is kept as the hub sent it and filtered by `PARSER_STAMPS` when read. In the RomM browser, platform logos, collection covers and game covers are saved (`cachedImage`, one per row)
as they come into view, as 88 px WebP: RomM's small covers are ~96 KB PNGs, about 4 KB once shrunk.

**SteamGridDB** (`core/src/providers/steamgriddb`) needs an API key, set on the device or on the hub (`STEAMGRIDDB_API_KEY`); the web app goes through the hub. Choosing a cover, best effort:
- Game: by Steam app id for a game saved from Steam; else (or if that has no grid) by name (accents and apostrophes ignored), taking an exact match, else the first search hit containing the whole name (SteamGridDB lists "Pokémon Platinum Version" above its ROM hacks, which have shorter names).
- Grids: 600x900, static, styles `alternate`, `white_logo` and `material` only (`no_logo` is textless, `blurred` is a blurred backdrop). The style is the uploader's label, so text is not guaranteed.
- Pick: the first English grid as listed, else the first of any language. Scores were 0 on the games checked, so the list order is not a quality ranking.

**libretro-thumbnails** (`core/src/content/boxart.ts`) needs no key and no hub. The app ships one index of boxart file names per platform (`web/src/boxart-index/<RomM slug>.json`,
about 1.9 MB, 520 KB gzipped), each a chunk loaded only when a game on that platform is looked up; the PWA's service worker does not precache them. Images come from
`raw.githubusercontent.com` on demand (the web app through the hub). Switch and PC have no index, and a game without a platform (Zelda Dungeon) is not looked up.
- Matching: both sides go through `plainTitle`, then a MiniSearch AND query, typo-tolerant only in words of 6+ letters. A hit must contain exactly the query's numbers,
  so a sequel never matches another. An exact title wins, then a release outside Japan, then the shortest title. `ALIASES` holds titles filed under another name.
- The index keeps one file per title (USA, then World, then Europe), without betas, demos, hacks, unlicensed releases or anything in [brackets].
- **Regenerate** with `npm run boxart-index` (git and network, under a minute) and commit the files. It lists each repo with a blobless clone, not the GitHub API
  (60 requests an hour), and resolves symlinks: a title that exists only as one is stored as `[title, file]`. A new system is a row in `LIBRETRO_REPOS`.

## RomM (`core/src/providers/romm`)
Cover matching ignores accents, apostrophes, punctuation and articles. RomM's own search is literal, so a title it finds nothing for is searched again by its two longest words
(`findRom`), keeping only a name that contains the whole title.

Not a guide site: `RommClient` browses a user's RomM server (platforms, regular + smart collections, paged roms) and matches a home game by name for
cover art. The app calls RomM directly with native HTTP (`web/src/romm.ts`, CapacitorHttp; RomM sends no CORS headers, so a plain browser build cannot
call its API) with the token set on the device or copied from the hub at pairing. The web app goes through the hub, which adds its own token (`hubRommClient`). Covers under `/assets/romm/resources` are public.
- Auth: a pasted API key, or a pairing code from RomM's own Settings > Client API Tokens > Pair device dialog (`POST /api/client-tokens/exchange`,
  anonymous, code single-use for 60 s, 5 tries per minute per IP). The token keeps the scopes picked in that dialog; the app needs `roms.read`,
  `platforms.read`, `collections.read`. RomM's device flow (`/api/auth/device/init`) is not used: its approve page drops the return path when login is OIDC.
  Stored in settings (localStorage), not in backups.
- Art: the `coverArt` source (see Box art). Match: RomM search for the title, then the shortest RomM name containing the
  whole normalized title (RomM's search is unranked and also hits alternative names), else its first hit.
- Browser (`web/src/RommBrowser.tsx`): Platforms / Collections, then games; picking one asks which source to search, then opens Add Game with that search run.
- Add Game (`web/src/Search.tsx`): with RomM connected there is no source picker. A typed search always goes to the RomM library first; tapping a
  game asks which guide site to search (`SourceSheet`), then runs that site's search with the RomM name, ranking results on the game's platform first
  and marking ones the library holds ("In Library"). A title the library does not have goes straight to
  the `SourceSheet`; below library results, "Search guide sites" opens it for the typed title.
  The next typed search goes back to RomM. Without RomM, a Source dropdown picks the site before
  searching; RomM is never offered as a source itself.

# Library, data, sync and backup

**Library** (`groupLibrary`, core/src/content/game.ts): games with saved guides, pinned first, then most recently read. Filter matches game titles only; search inside content stays within
one guide. Re-download is per guide and replaces the saved copy only once the new one has fully arrived. Storage use is read from `navigator.storage.estimate` (secure contexts only, so absent over
plain-http LAN), `persist()` requested once, warning at 80%. `ContentService.storageUse` splits it by part; what the estimate counts beyond them (browser overhead, app files, not yet reclaimed space) is shown as Other. Its image size is `SavedGuide.imageBytes`, measured once for older guides. Nothing is ever deleted automatically. Bookmarks are reading positions labelled from the nearest author contents heading or page title.

## Data model
One `GameRecord` per game (core/src/content/game.ts), keyed `<provider>:<gameId>`; small (no guide bodies), loaded whole, saved whole behind `GameStore`.
- Identity: `title`, `platform`, `sources` (provider + game id per site). Slots for later phases: `art` (`url` and/or saved `image`, `source`), `meta` (`year`), `achievements`. Art is described under [box art](../sources_and_providers/romm_and_box_art.md#box-art); the others are empty.
- `guides: SavedGuide[]`: `key` (`<provider>:<guide id>`), `ref`, `savedAt`, `bytes`, reading state (`lastReadAt`, `position`, `reflow`, `bookmarks`). Guide bodies (text/pages/images with saved assets)
  stay in `GuideStore` keyed by guide key, so the list never loads 400 KB bodies.
- `lastGuide` (resume target), `pinned`, `finished`. A record outlives its last guide (pin/finished/art are kept); the Library only lists games with saved guides.

Web persistence is IndexedDB db `wutdo` v3: `games`, `body`, `state`. `migrateLegacyData` (web/src/idbStore.ts; pure transform `gamesFromLegacy` in core) runs once at startup before the UI: it folds the old
`meta` store, `state/shelf` and localStorage `guide-shelf.position` / `guide-shelf.reflow` into game records, writing games and the `games-migrated` flag in one transaction. The old stores
and keys stay untouched as a rollback copy. Settings (including AI/RetroAchievements keys and the hub key) stay in localStorage and are never part of game data.

**Sync** (core/src/content/sync.ts, `GuideSync`): one package per guide on the hub, holding its `ReadingState`. Pinned and finished stay on the device.
- **Adding a field:** put it on `ReadingState` (`game.ts`) and give it a rule in `RULES`. That covers keep-progress, backups and sync. Devices send changed fields only, so an older app leaves fields it does not know alone. Raise `SYNC_VERSION` only for a breaking change: older apps then stop syncing that guide. Keep rebuildable data (embeddings) out.
- **Merge:** three-way against the package as last synced (the base). An entry the base had and one side lacks was deleted there. Place, rewrap and `lastReadAt` move together, from the side that changed or else the later `lastReadAt`.
- **Base invariant:** a guide that enters the library without its earlier reading state must drop its base (`GuideSync.forget`), or its missing bookmarks count as deleted and sync removes them everywhere.
- **When:** guide opened (waits at most 1.5 s), closed, downloaded; 10 s after the last scroll (place only, at most every 5 min); once when the app is backgrounded; Home shown or resumed (at most once a minute). No background timers and no retries; a failed sync waits for the next of these.
- Device records sit in IndexedDB `state` under `sync:<guide key>`, because raising the database version would lock an older app out of the library.

**Backup** (core/src/content/backup.ts): `exportGames(keys?)` -> one JSON file (`format: wutdo-backup`; `guide-shelf-backup` also accepted, `version: 1`) of whole games: records plus guide bodies, binary as `{"$b64": ...}`.
No settings or credentials by construction. `importBackup` merges (`mergeGame`), never drops: guides are unioned; for a guide on both sides the newer download supplies the copy, the more
recently read side supplies position/reflow/`lastReadAt`, bookmarks are unioned by id; `pinned`/`finished` kept if either side has them; `lastGuide` is the most recently read; title, platform, art,
meta, achievements stay as here unless empty. The file is built as one string, so export a very large library per game. Android: Capacitor Filesystem (cache) + Share for export (the WebView ignores
download links); import uses a plain file input, which the WebView hands to the system picker.

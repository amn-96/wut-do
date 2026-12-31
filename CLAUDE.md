# WutDo

Game-guide reader. Fetches guides from external sites, caches them, and shows them in a readable form. Target is an Android app
(Capacitor) on landscape retro handhelds (Retroid Pocket Duo, AYN Thor), with a hub server and its web app. Test device: Retroid
Pocket Duo (landscape, bottom screen 640x480 CSS px), reachable over adb. UI rules: `docs/design_layout/`.

## Architecture
- One folder per site under `packages/core/src/providers/<site>/`: that site's scraping and its viewing/rendering quirks live
  there and nowhere else.
- Every site exposes the same `GuideProvider` contract and returns the same normalized content types. All sites flow through one
  central content layer (search, list, fetch, cache, library) in core; the frontend only talks to that layer.
- Logic goes in `packages/core` (no platform deps; network only via `HttpClient`). `packages/web` is a thin shell; `packages/server`
  is an optional helper with a shared raw-response disk cache (browser-backed fetching for Cloudflare, proxy, yt-dlp).
- Docs index: `docs/README.md`. What's next: `docs/ROADMAP.md`.

## Constraints
- Cloudflare sites need real Chromium; curl/fetch get 403. Be gentle with request rate: serialize per host, cache aggressively.
- Fixtures in `packages/core/test/fixtures/` are gitignored third-party content; provider tests skip when absent. `sh scripts/fetch-fixtures.sh` gets them from the `test-fixtures` branch (Forgejo only, never push it to GitHub); `publish` replaces it with the local set.
- Changing anything a provider's parse output depends on (its folder, `html.ts`, `types.ts`, `content/view.ts`, `content/assets.ts`, `content/archive.ts`, and what they import) needs `npm run stamp`, committed with the change. It changes that provider's `PARSER_STAMPS`, so devices stop trusting hub archives built by the old code. `test/stamps.test.ts` fails until you run it.
- `npm test`, `npm run typecheck`. Run Chromium server with `API_KEYS=<43+ char key> CHROMIUM_PATH=/path npm run dev:server` (key: `npm run -s keygen -w @wutdo/server`); the app sends it from Settings > Server API key. Hub Docker deploy: `docs/hub/setup.md`.

## Pokédex data
Built by hand on the `pokedex-data` branch (Forgejo only, never push it to GitHub); builds only copy it in. Steps: `docs/sources_and_providers/pokedex.md`.

## UI checks
`source scripts/ui-env.sh && npm run ui-shots -w @wutdo/web`, then look at the screenshots. Add new screens to that script. Details: `docs/testing/ui_testing.md`. Developer scripts live in `scripts/`.

## Publishing
- Push the same `main` to both remotes: `git push origin main && git push github main`. No PRs or GitHub merges.
- Log changes in `CHANGELOG.md` under the next version. Bump `VERSION` only to release.

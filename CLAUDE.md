# WutDo

Game-guide reader. Fetches guides from external sites (GameFAQs, Neoseeker, Zelda Dungeon), caches them, and shows them in a
readable form. Target is an Android app (Capacitor) on landscape retro handhelds (Retroid Pocket Duo, AYN Thor).

## Goals
- Fetch guides/content from external sites and display them readable, especially text-heavy GameFAQs/Neoseeker guides.
- Fetched guides are cached; stub a friendly "offline guide list" for managing downloaded content.
- Stretch: detect the game on the top screen. Stretch: Steam guide integration (needs API + user auth).

## In scope now
MVP on device: Capacitor Android shell, touch/landscape UI per `docs/DESIGN.md`, then more backends. Test device: Retroid Pocket Duo
(landscape, bottom screen 640x480 CSS px), reachable over adb.

## Architecture
- One folder per site under `packages/core/src/providers/<site>/`: that site's scraping and its viewing/rendering quirks live
  there and nowhere else.
- Every site exposes the same `GuideProvider` contract and returns the same normalized content types. All sites flow through one
  central content layer (search, list, fetch, cache, library) in core; the frontend only talks to that layer.
- Logic goes in `packages/core` (no platform deps; network only via `HttpClient`). `packages/web` is a thin shell; `packages/server`
  is an optional helper with a shared raw-response disk cache (browser-backed fetching for Cloudflare, proxy, yt-dlp).
- Details: `docs/ARCHITECTURE.md` (fetching findings), `docs/FIXTURES.md`, `docs/BACKEND_API.md`, `docs/PROFILING.md` (on-device perf). What's next: `docs/ROADMAP.md`.

## Constraints
- Cloudflare sites need real Chromium; curl/fetch get 403. Be gentle with request rate: serialize per host, cache aggressively.
- Fixtures in `packages/core/test/fixtures/` are gitignored third-party content; provider tests skip when absent.
- Changing anything a provider's parse output depends on (its folder, `html.ts`, `types.ts`, `content/view.ts`, `content/assets.ts`, `content/archive.ts`, and what they import) needs `npm run stamp`, committed with the change. It changes that provider's `PARSER_STAMPS`, so devices stop trusting hub archives built by the old code. `test/stamps.test.ts` fails until you run it.
- `npm test`, `npm run typecheck`. Run Chromium server with `API_KEYS=<43+ char key> CHROMIUM_PATH=/path npm run dev:server` (key: `npm run -s keygen -w @wutdo/server`); the app sends it from Settings > Server API key. Hub Docker deploy: `docs/HUB.md`.

## Publishing
- One history on two remotes: `origin` (Forgejo) and `github` (public). Push the same `main` to both, together: `git push origin main && git push github main`. They must never diverge.
- No PRs for our own changes, and no squash or rebase merges on GitHub: they rewrite hashes. GitHub's "changes must be made through a pull request" rule is bypassed by the owner's account; that message on push is expected.
- Everything pushed is public: no private hosts, addresses or home paths. Commit as `amn-96` with the noreply address.
- Pushing `origin` redeploys the hub. Don't wait on CI.
- Changes go under the next version in `CHANGELOG.md` as `Unreleased`; `VERSION` is bumped only for a release.

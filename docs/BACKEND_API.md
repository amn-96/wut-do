# Server API (v1)

Base: `https://<hub>/api/v1` (dev: `http://127.0.0.1:8787/api/v1`). Every endpoint needs `Authorization: Bearer <key>`
except `POST /pair` (it takes a pairing code instead); the only other open paths are outside `/api/v1`: `GET /healthz`, which answers `200 ok` and nothing else, the static files of the admin page and web app (`/admin`, `/app/*`, `/assets/*` and the icons; `/` redirects to `/admin`; see Admin page and web app), and `POST /login` / `POST /logout`. It exists for the container
healthcheck and uptime monitors; it reveals no version, config or dependency state.

## Auth
- https only: `426 {"error":"https required"}` for every `/api/v1` call unless a trusted proxy (`TRUSTED_PROXY`) sent `X-Forwarded-Proto: https`. With `TRUSTED_PROXY=0` only loopback connections are answered.
- Keys are 32 random bytes as base64url (43 chars; shorter keys stop the server from starting). Generate one:
  `docker compose run --rm hub keygen` (or `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`).
- `API_KEYS` (comma-separated) and/or `API_KEYS_FILE` (one key per line, `#` comments; created with one key on first start if the file is missing). Several keys may be valid
  at once: add the new key, move clients over, then delete the old one and restart (revocation = removing the line).
- Two roles. **Admin** keys come from `API_KEYS`/`API_KEYS_FILE` and may call everything. **Device** keys are issued by pairing (below) and may call
  everything else; admin endpoints (`/pair/code`, `/devices`, `/cache`, `/settings`, `/hub/*`, `DELETE /archives`) answer `403 {"error":"admin key required"}`.
- **Viewer**: a dashboard session from `POST /login {"user","password"}` (`HUB_USER` / `HUB_PASSWORD`; `501` while `HUB_PASSWORD` is unset, `401` and a failed-auth count on a wrong pair). `204` sets an HttpOnly, SameSite=Strict signed cookie good for 30 days; changing the password ends every session. `POST /logout` clears it. It is what the web app signs in with, so a session may call `/session`, `/health`, `/proxy`, `/archives*`, `/jobs`, `/romm/*`, `/ra/*`, `/ai/hub/chat/completions`, `/ai/hub/embeddings` and `/sync*`; everything else is `403`, as is `DELETE /archives`. A valid bearer key wins over the cookie.
- Keys are SHA-256 hashed and compared with `timingSafeEqual` against every configured key. Wrong or missing: `401`.
- Rate limits are token buckets per key and per client IP (`RATE_BURST` default 1000, refill `RATE_PER_MIN` default 3000; an image-heavy guide is hundreds of requests in seconds): `429` with
  `Retry-After`. An IP with more than `AUTH_FAILURES_PER_10_MIN` (10) failed keys gets `429` for everything until it refills.
- Client IP is the socket address, or with `TRUSTED_PROXY=<n>` the n-th entry from the right of `X-Forwarded-For`. Set it to the number of
  reverse proxies in front, otherwise all clients share the proxy's address and one bucket.
- Logs are JSON lines with `t` and `event`. Headers, bodies, cache keys, keys and pairing codes are never logged, so keys and AI `apiKey`s cannot appear.
  - `request` (every request): ip, `key` label (admin keys: first 8 hex chars of the key hash) or `device` (device keys: the device name), method, path, target host, `cache` (`/proxy` only: `hit`, `miss`, `stale`, or `bypass` = fetched but not cacheable), status, ms.
  - `fetch.upstream`: host, `via` (`chromium`|`plain`), status, ms, bytes. One per real upstream fetch.
  - `cache.read`: host, `kind` (`page`|`image`), `outcome` (`hit`|`stale`|`miss`|`bypass`). One per cached lookup, whether it came from `/proxy` or the hub's own providers.
  - `cache.write`: host, bytes, `kind` (`page`|`image`).
  - `archive.put`: key, bytes. `archive.delete`: key.
  - `precache.start`: provider, title. `precache.done`: provider, title, pages, images, failed (image count), `error` when the guide itself failed.
  - `settings.change`: fields (the values just set).
  - `device.pair`: deviceId, name. `device.revoke`: deviceId, name. `device.seen`: deviceId, name; once per device per hub process, on its first authenticated request.

## Env
| Var | Default | |
|---|---|---|
| `PORT`, `HOST` | `8787`, `127.0.0.1` (image: `0.0.0.0`) | bind |
| `API_KEYS`, `API_KEYS_FILE` | required | see Auth |
| `CORS_ORIGINS` | `http://localhost,http://localhost:5173` | comma-separated; the Capacitor origin is `http://localhost`. Not a security boundary |
| `TRUSTED_PROXY` | `0` | reverse-proxy hops to trust for `X-Forwarded-For` |
| `PROXY_ALLOW_HOSTS`, `BROWSER_HOSTS` | the guide/image hosts | `/proxy` allowlist; the Cloudflare subset fetched with Chromium |
| `AI_ALLOW_BASE_URLS` | empty (endpoint off) | exact base URLs `/ai/chat` may call |
| `MEDIA_ALLOW_HOSTS` | YouTube hosts | `/media/resolve` |
| `NUM_JOB_WORKERS` (1) | | Archive builds run at once (they read the cache, fetching only what was never stored); fresh pre-cache jobs still run one at a time |
| `CHROMIUM_PATH`, `CHROMIUM_SANDBOX` (`0` = `--no-sandbox`), `BROWSER_IDLE_MS` (120000), `BROWSER_IMAGE_CONCURRENCY` (4) | | Chromium starts on demand and closes when idle; image fetches in flight per Cloudflare host |
| `UI_DIR` | `packages/web/dist-hub` | the built hub web pages (see Hub web pages) |
| `HUB_USER`, `HUB_PASSWORD` | unset (login off) | dashboard login (role viewer, see Auth) |
| `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` | unset (off) | the hub's own OpenAI-compatible model for the web app and connected devices; `POST /ai/hub/chat/completions` (any role) forwards an OpenAI chat body with this key and model. The key never reaches the browser |
| `OPENAI_EMBEDDING_MODEL` | unset (guide search off) | embedding model on the same server; `POST /ai/hub/embeddings` (any role) forwards an OpenAI embeddings body with it, `501` when unset |
| `RA_USERNAME`, `RA_API_KEY` | unset (off) | RetroAchievements account for connected apps (see Integrations) |
| `ROMM_URL`, `ROMM_API_TOKEN` | unset (off) | RomM library for connected apps (see Integrations) and the admin page's covers: `GET /romm/match?title=` (any role) returns `{name, coverUrl?, url}` (the game's RomM page) or `404`; the token stays on the hub, covers load straight from RomM (they are public) |
| `DATA_DIR` | `./data` (image: `/data`, a volume) | the cache lives in `<DATA_DIR>/cache` |
| `CACHE_PAGE_TTL_HOURS`, `CACHE_IMAGE_TTL_HOURS` | 720, 2160 | how long a cached page / image (`bytes=1`) is served before it is refetched |
| `MAX_ARCHIVE_BYTES` (256 MiB) | | largest guide archive a device may upload (compressed) |
| `MAX_BODY_BYTES` (2 MiB), `MAX_RESPONSE_BYTES` (25 MiB), `FETCH_TIMEOUT_MS` (30000), `BROWSER_TIMEOUT_MS` (90000), `AI_TIMEOUT_MS` (120000) | | limits |
| `RATE_PER_MIN`, `RATE_BURST`, `AUTH_FAILURES_PER_10_MIN` | 3000, 1000, 10 | |

## GET /health
`200 {"ok":true,"ytdlp":"2025.01.01"|null,"ai":true|false,"device":"Duo"|null}`. Authenticated; the app uses it to test a pairing. `device` is the paired device's name (`null` for an admin key), which the app shows in Settings.

## GET /proxy?url=<https url>[&bytes=1]
Allowlisted GET. `bytes=1` returns the raw response body (images): for Chromium hosts that is the network response, not the rendered DOM, and an
HTML answer to it (a challenge) comes back as `403`. Image hosts (`faqs.neoseeker.com`, `i.neoseeker.com`, `cdn.staticneo.com`) are plain fetch. Hosts in `BROWSER_HOSTS` (GameFAQs, Neoseeker, Zelda Dungeon; Cloudflare) are fetched with headless Chromium (returns rendered DOM as `text/html`, can take 3-15s on first hit per host, pages one at a time per host with an 800 ms gap, later pages read by same-origin `fetch()` from the warmed page); `bytes=1` on those hosts is fetched from that page too, up to `BROWSER_IMAGE_CONCURRENCY` at once per host. Fetch rules are shared with the app (`core/src/browser.ts`). Other allowlisted hosts use plain fetch.
- `400` missing/invalid url. `403 {"error":"host not allowed: <host>"}` unless the URL is plain https (default port, no credentials) on a `PROXY_ALLOW_HOSTS` host.
- Plain fetches connect only to public addresses (loopback, private, link-local, CGNAT and mapped ranges are refused at connect time, so DNS rebinding does
  not help), follow at most 3 redirects and re-check the allowlist on each, and stop at `FETCH_TIMEOUT_MS` / `MAX_RESPONSE_BYTES`. Chromium pages only load their own host (plus `challenges.cloudflare.com`; ads and embeds are blocked) and
  do not load page images, media or fonts.
- Cache: raw successful answers (2xx; never errors, timeouts, or an HTML answer to `bytes=1`) are stored on disk keyed by SHA-256 of the URL and the `bytes` flag, shared by every key and device. The proxy serves them as received; only archive builds parse them (see Guide archives). A fresh entry is served with no upstream call; an expired one is refetched and overwritten. Concurrent identical misses share one upstream fetch. There is no eviction or size cap; purge with `DELETE /cache`.
- Otherwise upstream status and body are returned verbatim; headers: `content-type`, `x-final-url` (after redirects). `504` on timeout, `502` on other upstream failure.

## Integrations: GET /session, GET /romm/*, GET /ra/{endpoint}.php
Any role unless noted. `/romm/*` and `/ra/*` are for the web app: the hub adds its own credentials.
- `GET /session` returns `{"role","ai","embeddingModel","romm","ra"}`: which integrations the hub supplies. `embeddingModel` is the model's name (`""` when unset), so clients can tell when a guide's vectors came from another model.
- `GET /credentials` (device or admin key, `403` for a login) returns the accounts themselves, `{"romm"?:{"url","token"},"ra"?:{"username","apiKey"},"ai"?:{"baseUrl","apiKey","model","embeddingModel"}}`. The Android app keeps a copy and calls RomM and RetroAchievements directly; for AI it uses `/ai/hub` and calls the model directly only when the hub is down.
- `GET /romm/api/{platforms|collections|collections/smart|roms}` is forwarded to RomM with the hub's token; `GET /romm/assets/...` (public covers) without it. Other paths are `404`.
- `GET /ra/{API_GetGame|API_GetGameList|API_GetGameInfoAndUserProgress|API_GetUserProfile}.php` is forwarded to RetroAchievements with `z`, `y` and `u` replaced by the hub's account. Others are `404`.
- `501` when not configured. `502` when the service refuses the hub's credentials.

## Pairing and devices
Instead of copying a key by hand, an admin creates a short-lived code and the device trades it for its own key.
- `POST /pair/code` (admin) returns `{"code":"K7M2QX9P","expiresAt":<epoch ms>}`. Eight characters from `A-Z2-9` without `I L O 0 1`; single use; valid 10 minutes; kept in memory, so a hub restart voids unused codes.
- `POST /pair` (no bearer) with `{"code","name"}` (name 1-64 characters, shown in the device list and logs) returns `{"key","deviceId"}`; the key is 32 random bytes as base64url and is shown only this once. A wrong, used or expired code is `401` and counts as a failed auth for the caller's IP (see rate limits). `400` for a bad name.
- `GET /devices` (admin) returns `[{"id","name","pairedAt","lastSeenAt"}]` (epoch ms), never key material.
- `DELETE /devices/:id` (admin) revokes the key immediately: `204`, or `404` for an unknown id.
- Devices live in `<DATA_DIR>/devices.json` as SHA-256 key hashes. `lastSeenAt` is live in memory and written to disk at most once a minute per device.

## Guide archives: GET /archives, GET /archives/info, GET /archives/chunk, PUT /archives, POST /archives/build, DELETE /archives
Any key (device or admin) or a login, except `DELETE` (admin only). Other devices download an archived guide in one go instead of scraping it page by page and image by image. Archives come from three places: a device that scraped a guide itself uploads it (Game menu > Upload to hub), a device that fetched a guide through `/proxy` asks the hub to build one (`/archives/build`), and admin precache writes one per finished job. The offline Pokédex is one too: the hub builds it at startup when it has none. Files live under `<DATA_DIR>/archives`; the hub never unpacks them.
- The archive is the gzip of a JSON document (`format: "wutdo-guide-archive"`, `version: 1`, the `ref` and the guide's `content` with its images as base64), built by core's `packArchive`.
- Each archive carries the parser stamp of the code that parsed it (core's `PARSER_STAMPS`, one hash per provider, see `npm run stamp`). Devices ignore archives whose stamp differs from their own: they are left out of the hub list and a download scrapes instead. At startup the hub queues a rebuild from its cache for every archive whose stamp differs from its own, so a deploy that changes a stamp re-stamps them. After `DELETE /cache` a rebuild has to fetch the guide again.
- `PUT /archives`: body is the gzip; header `x-archive-ref` is the guide's `GuideRef` as URI-encoded JSON, optional `x-archive-parser` the stamp the guide was parsed with. `201` with the listing entry. `400` when the body is not gzip or the ref is missing, `413` over `MAX_ARCHIVE_BYTES`. Uploading the same guide again replaces it.
- `GET /archives` returns `[{"key","ref","bytes","uploadedAt","parser"}]`, newest first. `key` is `<provider>:<guide id>`, `bytes` the compressed size.
- `GET /archives/info?key=` returns one entry, or `404`.
- `GET /archives/chunk?key=&start=&end=` returns bytes `[start, end)` of the file (`400` for a bad range, `404` for an unknown key). The app asks for 1 MiB at a time so a slow link shows steady progress.
- `DELETE /archives?key=` (admin) removes one archive: `204`, or `404` for an unknown key. A queued or running job for that guide writes it again.
- `POST /archives/build {"ref"}`: `202` with the queued job (it shows in `GET /jobs`). The job parses the guide from the hub's cache, taking cached copies however old and fetching only what is not cached (evicted entries, images that failed before), so a guide the device just fetched through `/proxy` costs the site nothing. The app sends this after it fetched a guide through the hub in Auto or Server only mode, and not after the user chose to download on-device, since the hub would then have to scrape the whole guide again.

## Reading-state sync: GET /sync, GET /sync/package, PATCH /sync/package
Any key or a dashboard login. One package per guide, shared by every device: place, rewrap, bookmarks, AI summaries and searches. The hub stores `state` without reading it, so new fields need no hub change. Files: `<DATA_DIR>/sync/<sha256 of key>.json`. How devices merge: `docs/ARCHITECTURE.md`.
- `GET /sync` returns `[{"key","id","rev","updatedAt","updatedBy"}]`. `id` is set when the package is created, `rev` changes on every write, `updatedBy` is the device name, `Web` or `Admin`.
- `GET /sync/package?key=` returns those fields plus `{"format":"wutdo-sync","version":1,"ref","state"}`, or `404`.
- `PATCH /sync/package` with `{"key","ref","version","state","baseRev"?}`: each field in `state` replaces that field, the others stay. `200` with the entry as listed. `409 {"current": package | null}` when `baseRev` is not the package's `rev` (leave it out only to create one) or `version` is older than the package's. `400` when a field is missing.

## GET /settings, PUT /settings
Admin only. Hub tunables that take effect immediately, with no restart. `GET` returns the effective values; `PUT` takes a partial JSON object, validates it, applies it, saves it and returns the new effective values. Any invalid field (unknown name, non-integer, out of range) is `400 {"error":...}` and nothing is changed.

| Field | Range | Env default |
|---|---|---|
| `cachePageTtlHours`, `cacheImageTtlHours` | 0-87600 | `CACHE_PAGE_TTL_HOURS`, `CACHE_IMAGE_TTL_HOURS` |
| `browserImageConcurrency` | 1-16 | `BROWSER_IMAGE_CONCURRENCY` (applies to image fetches that start after the change) |
| `browserIdleMs` | 1000-86400000 | `BROWSER_IDLE_MS` |
| `ratePerMin`, `rateBurst` | 1-1000000 | `RATE_PER_MIN`, `RATE_BURST` |

Saved overrides live in `<DATA_DIR>/settings.json` and win over env, which wins over the built-in defaults; delete a key from the file (and restart) to fall back to env. Logged as `settings.change` with the fields sent.

## GET /cache, DELETE /cache
Admin only. `GET` returns `{"entries":n,"bytes":n}` (body bytes on disk). `DELETE` removes every entry and returns the same shape (zeros).

## Admin page and web app, `/hub/*`
- `/admin` (`/` redirects here): one static page (`packages/web/hub.html` + `src/hub/`, built with `npm run build:hub -w @wutdo/web`; the Docker image builds it). It needs a login (or a saved admin key), then asks for an admin key once (kept in localStorage; its data calls are normal admin calls). Tabs, by URL hash:
  - `#overview`: cache size (with purge), request and upstream metrics.
  - `#guides`: search and pre-cache, jobs, and archived guides by game, each with delete and its RomM cover linking to the game in RomM (when `ROMM_URL` is set). Archives from older parser code show as rebuilding.
  - `#devices`: pairing code, paired devices (revoke).
  - `#settings`: the runtime settings, which integrations are configured, appearance, change admin key.
- `/app/`: the app itself (`packages/web/app.html`, the same `App.tsx` as Android), with its own manifest and a service worker (`src/serviceWorker.js`) that keeps the built files. Guides and reading state are in IndexedDB, as on a device.

Develop them with `npm run dev:hub -w @wutdo/web` (proxies `/api` to a hub on 8787); the admin page is at `/hub.html` there and the app at `/app.html`.

All `/hub/*` routes are admin only. The hub runs core's providers server-side, but their HTTP goes through the same allowlist, disk cache and coalescing as `/proxy`, so a search or pre-cache fills the cache that devices read.
- `GET /hub/sources` returns the providers as `[{"id","name"}]`.
- `GET /hub/search?q=[&providers=a,b]` returns `[{"provider","name","games":[Game],"error"?}]`, one entry per provider (all, or those listed); a failing provider reports `error` and the others still answer. `400` without `q`.
- `GET /hub/guides?provider=&gameId=&title=&url=` takes a game as returned by search and returns its `[GuideRef]`, best first. `400` when a parameter is missing or the provider is unknown.
- `POST /hub/precache {"ref": GuideRef}` queues a guide: the provider fetches its pages, then every image is fetched as bytes, all through the cache. One guide runs at a time, the rest wait; a guide already queued or running returns its existing job. `202` with the job. `400` for an unknown provider.
- `GET /jobs` (any role) returns every job since start: `[{"id","ref","fillGaps","source","status":"queued"|"running"|"done"|"failed","phase":"pages"|"images","done","total","pages","images","failed":[image urls],"error"?}]`. Providers' own page delays and the per-host serialization still apply.
- `GET /hub/metrics` returns counters since the hub started (not persisted): `{"since","requestsByClient":{<device name | "admin <key label>" | "unauthenticated">:n},"cache":{"hit","stale","miss","bypass"},"cacheWrites":{"count","bytes"},"upstream":{<host>:{"fetches","bytes","byStatus":{<status>:n}}}}`. They are fed by the same events as the log.

## POST /media/resolve
Request `{"url":"https://www.youtube.com/watch?v=..."}` (https, host in `MEDIA_ALLOW_HOSTS`, else `403`). Runs `yt-dlp -J --no-playlist`. The published image does not include yt-dlp, so this answers `501` there.
Response `200`:
```json
{"id":"", "title":"", "uploader":"", "duration":0, "thumbnail":"", "webpageUrl":"",
 "formats":[{"id":"18","ext":"mp4","height":360,"url":"<direct stream url>"}]}
```
Only muxed (audio+video) formats are listed. Stream URLs are short-lived and IP-bound, so play them from a client that
shares the server's egress IP, or add a streaming relay endpoint (not built).
Errors: `501 yt-dlp not installed`, `502 <yt-dlp stderr>`, `400 url required`.

## POST /ai/chat
Passthrough to an OpenAI-compatible endpoint. Body: `{"baseUrl":"http://host:11434/v1","apiKey":"optional", "model":"", "messages":[...], "stream":true}`.
`baseUrl` must equal (ignoring a trailing slash) an entry of `AI_ALLOW_BASE_URLS`, else `403`; redirects are not followed. `baseUrl`/`apiKey` are stripped, the rest is forwarded to `<baseUrl>/chat/completions`.
Response (JSON or SSE) is streamed back unchanged. The key is forwarded to that endpoint only, never stored or logged.

## Client contract for ports
A port needs only: (1) core's `HttpClient` implemented with native HTTP, (2) the OpenAI-compatible AI calls (direct), (3) optionally
`/media/resolve` if YouTube is wanted. Everything else is client-side logic in `packages/core`. The app's `ProxyHttpClient(url, apiKey)` already sends the Bearer key.

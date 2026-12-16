# Server API (v1)

Base: `https://<hub>/api/v1` (dev: `http://127.0.0.1:8787/api/v1`). Every endpoint needs `Authorization: Bearer <key>`
except `POST /pair` (it takes a pairing code instead); the only other open path is `GET /healthz` (outside `/api/v1`), which answers `200 ok` and nothing else. It exists for the container
healthcheck and uptime monitors; it reveals no version, config or dependency state.

## Auth
- Keys are 32 random bytes as base64url (43 chars; shorter keys stop the server from starting). Generate one:
  `docker run --rm guide-shelf-hub keygen` (or `openssl rand -base64 32 | tr '+/' '-_' | tr -d '='`).
- `API_KEYS` (comma-separated) and/or `API_KEYS_FILE` (one key per line, `#` comments; use a Docker secret). Several keys may be valid
  at once: add the new key, move clients over, then delete the old one and restart (revocation = removing the line).
- Two roles. **Admin** keys come from `API_KEYS`/`API_KEYS_FILE` and may call everything. **Device** keys are issued by pairing (below) and may call only
  `/proxy`, `/health`, `/media/resolve` and `/ai/chat`; admin endpoints (`/pair/code`, `/devices`, `/cache`, `/settings`) answer `403 {"error":"admin key required"}`.
- Keys are SHA-256 hashed and compared with `timingSafeEqual` against every configured key. Wrong or missing: `401`.
- Rate limits are token buckets per key and per client IP (`RATE_BURST` default 1000, refill `RATE_PER_MIN` default 3000; an image-heavy guide is hundreds of requests in seconds): `429` with
  `Retry-After`. An IP with more than `AUTH_FAILURES_PER_10_MIN` (10) failed keys gets `429` for everything until it refills.
- Client IP is the socket address, or with `TRUSTED_PROXY=<n>` the n-th entry from the right of `X-Forwarded-For`. Set it to the number of
  reverse proxies in front, otherwise all clients share the proxy's address and one bucket.
- Logs are JSON lines with `t` and `event`. Headers, bodies, cache keys, keys and pairing codes are never logged, so keys and AI `apiKey`s cannot appear.
  - `request` (every request): ip, `key` label (admin keys: first 8 hex chars of the key hash) or `device` (device keys: the device name), method, path, target host, `cache` (`/proxy` only: `hit`, `miss`, `stale`, or `bypass` = fetched but not cacheable), status, ms.
  - `fetch.upstream`: host, `via` (`chromium`|`plain`), status, ms, bytes. One per real upstream fetch.
  - `cache.write`: host, bytes, `kind` (`page`|`image`).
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
| `CHROMIUM_PATH`, `CHROMIUM_SANDBOX` (`0` = `--no-sandbox`), `BROWSER_IDLE_MS` (120000), `BROWSER_IMAGE_CONCURRENCY` (4) | | Chromium starts on demand and closes when idle; image fetches in flight per Cloudflare host |
| `DATA_DIR` | `./data` (image: `/data`, a volume) | the cache lives in `<DATA_DIR>/cache` |
| `CACHE_PAGE_TTL_HOURS`, `CACHE_IMAGE_TTL_HOURS` | 168, 2160 | how long a cached page / image (`bytes=1`) is served before it is refetched |
| `MAX_BODY_BYTES` (2 MiB), `MAX_RESPONSE_BYTES` (25 MiB), `FETCH_TIMEOUT_MS` (30000), `BROWSER_TIMEOUT_MS` (90000), `AI_TIMEOUT_MS` (120000) | | limits |
| `RATE_PER_MIN`, `RATE_BURST`, `AUTH_FAILURES_PER_10_MIN` | 3000, 1000, 10 | |

## GET /health
`200 {"ok":true,"ytdlp":"2025.01.01"|null,"ai":true|false}`. Authenticated; the app can use it to test a pairing.

## GET /proxy?url=<https url>[&bytes=1]
Allowlisted GET. `bytes=1` returns the raw response body (images): for Chromium hosts that is the network response, not the rendered DOM, and an
HTML answer to it (a challenge) comes back as `403`. Image hosts (`faqs.neoseeker.com`, `i.neoseeker.com`, `cdn.staticneo.com`) are plain fetch. Hosts in `BROWSER_HOSTS` (GameFAQs, Neoseeker, Zelda Dungeon; Cloudflare) are fetched with headless Chromium (returns rendered DOM as `text/html`, can take 3-15s on first hit per host, page loads serialized per host); `bytes=1` on those hosts is fetched from a kept-open warmed page, up to `BROWSER_IMAGE_CONCURRENCY` at once per host; other allowlisted hosts use plain fetch.
- `400` missing/invalid url. `403 {"error":"host not allowed: <host>"}` unless the URL is plain https (default port, no credentials) on a `PROXY_ALLOW_HOSTS` host.
- Plain fetches connect only to public addresses (loopback, private, link-local, CGNAT and mapped ranges are refused at connect time, so DNS rebinding does
  not help), follow at most 3 redirects and re-check the allowlist on each, and stop at `FETCH_TIMEOUT_MS` / `MAX_RESPONSE_BYTES`. Chromium may only navigate to allowlisted hosts and
  does not load page images, media or fonts.
- Cache: raw successful answers (2xx; never errors, timeouts, or an HTML answer to `bytes=1`) are stored on disk keyed by SHA-256 of the URL and the `bytes` flag, shared by every key and device. The hub never parses them. A fresh entry is served with no upstream call; an expired one is refetched and overwritten. Concurrent identical misses share one upstream fetch. There is no eviction or size cap; purge with `DELETE /cache`.
- Otherwise upstream status and body are returned verbatim; headers: `content-type`, `x-final-url` (after redirects). `504` on timeout, `502` on other upstream failure.

## Pairing and devices
Instead of copying a key by hand, an admin creates a short-lived code and the device trades it for its own key.
- `POST /pair/code` (admin) returns `{"code":"K7M2QX9P","expiresAt":<epoch ms>}`. Eight characters from `A-Z2-9` without `I L O 0 1`; single use; valid 10 minutes; kept in memory, so a hub restart voids unused codes.
- `POST /pair` (no bearer) with `{"code","name"}` (name 1-64 characters, shown in the device list and logs) returns `{"key","deviceId"}`; the key is 32 random bytes as base64url and is shown only this once. A wrong, used or expired code is `401` and counts as a failed auth for the caller's IP (see rate limits). `400` for a bad name.
- `GET /devices` (admin) returns `[{"id","name","pairedAt","lastSeenAt"}]` (epoch ms), never key material.
- `DELETE /devices/:id` (admin) revokes the key immediately: `204`, or `404` for an unknown id.
- Devices live in `<DATA_DIR>/devices.json` as SHA-256 key hashes. `lastSeenAt` is live in memory and written to disk at most once a minute per device.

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

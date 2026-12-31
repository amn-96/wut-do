# Hub (self-hosted scraping server)

The app fetches guides on the device. The hub is optional: a small server that fetches with headless Chromium, caches raw pages and
images for all your devices, and fetches from sites that need a real browser when a device can't. API reference and env vars: [api.md](api.md).

## Run it

You need Docker with the compose plugin. The image is Debian slim, Node 24 and system Chromium, running non-root on a read-only root filesystem, for amd64 and arm64.

**Published image** (`ghcr.io/amn-96/wut-do-hub`, tagged with each release version, its major.minor and `latest`), no clone needed:

```sh
mkdir wutdo-hub && cd wutdo-hub
raw=https://raw.githubusercontent.com/amn-96/wut-do/main
curl -fsSLO $raw/compose.hub.yaml -O $raw/packages/server/seccomp-chromium.json -o .env $raw/.env.example
mkdir -p data                         # cache, keys and paired devices; must be writable by PUID:PGID (default 1000)
docker compose -f compose.hub.yaml up -d   # listens on 127.0.0.1:8787 only
docker compose -f compose.hub.yaml logs hub   # the first start prints your admin key
```

Pin a version with `HUB_TAG=0.1.4` in `.env`. To update: `docker compose -f compose.hub.yaml pull && docker compose -f compose.hub.yaml up -d`.

**From source** (`compose.yaml` builds the same image locally):

```sh
git clone https://github.com/amn-96/wut-do.git wutdo && cd wutdo
sh scripts/fetch-pokedex.sh   # the Pokédex, from the newest released APK
cp .env.example .env && mkdir -p data
docker compose up -d --build
```

To update: `git pull && docker compose up -d --build`.

The admin key is stored in `data/api_keys.txt`. Add more keys there (one per line) or generate one with `docker compose run --rm hub keygen`.

To choose your own key instead, set `API_KEYS=<key>` in `.env` (it appears in `docker inspect`, so the file is the tidier choice).

## `wh`: guides from the command line

`wh` works with the guides in the hub's cache and never contacts a site. Run it on the hub's host:

```sh
docker compose exec hub wh            # a prompt with Tab completion
docker compose exec hub wh ls zelda   # one command
```

| Command | What it does |
|---|---|
| `ls [text]` | Guides in the cache as `source/game-title`, each `built`, `outdated` or `not built` |
| `build <name>` | Builds that guide's archive from the cache. A page that is not cached fails the build |
| `build --all` | Builds every guide without a current archive |
| `info <name>` | Pages and images cached, images missing, archive size and date |
| `rm <name>` | Deletes the archive; the cache is kept |
| `jobs` | What is building, queued, failed or missing images |

A guide is listed when its search or index page and its first page are cached, which is the case once a device has looked it up through the hub. A guide builds even with images missing, since some are dead at the source; check `info`, as images that were never fetched count the same.

The API answers only over https (`426` otherwise), so devices need a TLS reverse proxy in front that sends `X-Forwarded-Proto`: set `TRUSTED_PROXY=1` in `.env`, and `HUB_BIND` if the proxy
is on another machine. Without a proxy only the hub's own machine can connect, which in Docker means nothing outside the container.

API calls need `Authorization: Bearer <key>` or a web login. Fetches are limited to the guide and image hosts, and rate limits and failed-auth
throttling are built in.

Raw upstream pages and images are cached in `./data` (mounted at `/data`; `DATA_DIR`), shared by all devices, with no size cap:
`GET`/`DELETE /api/v1/cache` to inspect or purge.

## Connect the app

In the app, open Settings > Hub and set the hub URL and API key, or pair (below). Fetch mode, on the same page, picks Auto (the hub while it
answers, otherwise offers the device), On device, or Server only.

To add a device without copying the admin key, create a pairing code (valid 10 minutes, single use) and enter it under Pairing code:

```sh
curl -X POST -H "Authorization: Bearer <admin key>" https://<hub>/api/v1/pair/code
```

Each device gets its own key and shows up by name in `GET /api/v1/devices` and the logs; `DELETE /api/v1/devices/<id>` revokes it.
Paired devices are stored in `devices.json` under `DATA_DIR`.

## Web app

Open `https://<hub>/app`, log in with `HUB_USER` / `HUB_PASSWORD`, then install it: Share > Add to Home Screen on iOS, Install app in Chrome or Edge. It is the
Android app's interface without on-device fetching and the Android-only features (overlay, system brightness, Material You).

- Offline use needs https (or `localhost`): browsers do not run service workers on plain http.
- On iOS the installed app does not share storage with Safari, so log in and download guides inside the installed app.
- A new hub version is picked up the second time the app is opened.

## Integrations

Set these in the hub's `.env` and every connected app uses them: `ROMM_URL` and `ROMM_API_TOKEN`, `RA_USERNAME` and
`RA_API_KEY`, `STEAMGRIDDB_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` and, for guide search, `OPENAI_EMBEDDING_MODEL`.

- **Android app:** pairing over https copies the credentials to the device, which then calls RomM, RetroAchievements and SteamGridDB directly, with or without the hub. `ROMM_URL` must therefore be
  an address the device can reach. AI goes through the hub, and directly to the model only when the hub is down ([AI](../features/ai.md)). Changes in `.env` arrive the next time the app starts with the hub in reach. Untick Settings > Integrations > Use Hub-Configured Credentials to use the device's own, or tick Use My Own AI Server under AI Providers to do so for AI alone.
- **Web app:** its calls go through the hub, which keeps the credentials.

Everyone connected shares these accounts. Revoking a device deletes its copy only once that app next reaches the hub; to cut off a lost device, also rotate the tokens.

## Reverse proxy and keys

Put it behind your TLS reverse proxy (Caddy, nginx, Traefik, Pangolin...) pointing at `127.0.0.1:8787`, then use the public https URL in
the app. Rotate a key by adding a second line to `api_keys.txt`, switching the app, deleting the old line and `docker compose restart hub`.

The proxy must pass `X-Forwarded-Proto` (or every API call is refused) and `X-Forwarded-For`, and `TRUSTED_PROXY` must equal the number of proxies in front, or all clients share one rate limit.

## Container hardening

All capabilities are dropped except `SYS_CHROOT`, with `no-new-privileges`, a 768 MB memory cap, and the Chromium sandbox on (via
`seccomp-chromium.json`, Playwright's profile: Docker's default plus user-namespace syscalls). If your host forbids unprivileged user
namespaces, set `CHROMIUM_SANDBOX=0` in `.env` and drop the `seccomp=` and `cap_add` lines. yt-dlp is not in the image.

## Where to host it

Cloudflare is harsher on datacenter IPs: from a VPS, GameFAQs works and Neoseeker stays on its challenge page (403); from a home
(residential) IP both work.

## Admin page

Open `https://<hub>/` in a browser, log in with `HUB_USER` / `HUB_PASSWORD`, then enter an admin key once. All instance management is here:

- **Overview:** cache size (with purge) and request metrics.
- **Guides:** jobs, and the archived guides (delete).
- **Devices:** pairing code, list and revoke.
- **Settings:** runtime settings, which integrations are configured, appearance, change admin key.

Guides are read in the app or the web app, not here. Develop it with `npm run dev:hub -w @wutdo/web` against `npm run dev:server` (the server serves the built copy from
`packages/web/dist-hub`, `npm run build:hub -w @wutdo/web`).

## Responsible use

The hub is for your own devices. Do not expose it to the public internet or share your keys: the guides it caches belong to their authors and sites, and pages are fetched at a deliberately low rate. Follow each site's terms of use, and use it for personal reading and offline backup, not redistribution.

## Design notes
Debian trixie-slim + Node 24 + apt Chromium (~370 MB compressed, 1.38 GB unpacked). 
- **Debian, not Alpine.** Alpine was not smaller (448 MB / 1.58 GB with `chromium` and `font-noto`), and with the Chromium sandbox on its renderer is killed by seccomp-bpf (`pwritev2`, which musl issues), forcing
  `--no-sandbox`. Not the Playwright image: it bundles three browsers plus the toolchain; the hub needs one Chromium driven over CDP by `playwright-core`.
- **Chromium sandbox kept.** Docker's default seccomp profile blocks the user-namespace syscalls Chromium needs. Compose uses Playwright's `seccomp-chromium.json` (Docker's default plus `clone`/`unshare`/`setns`)
  and adds back only `SYS_CHROOT` (the namespace sandbox's `chroot("/proc/self/fdinfo/")` fails without it). All other capabilities dropped, uid 1000, read-only root filesystem, `/tmp` tmpfs. Playwright
  adds `--no-sandbox` itself unless launched with `chromiumSandbox: true` (`CHROMIUM_SANDBOX`, default on). The host needs unprivileged user namespaces (Debian 13: on).
- **yt-dlp left out** (~35 MB standalone binary; nothing in the app uses `/media/resolve` yet): it answers `501`.
- Chromium starts on the first browser fetch and closes after 120 s idle (cookies kept in memory, so a cleared challenge survives). Idle hub ~100 MB; during fetches 300-620 MB, peak 713 MB on a cold
  Neoseeker challenge, up to 1.5 cores. Pages load no images, media or fonts, and main-frame navigations are limited to the allowlist.

**Security model** (details in [api.md](api.md)): Bearer API key on every endpoint except `GET /healthz`; keys hashed and compared in constant time, rotation by listing several; token-bucket rate limits per key
and per IP plus a failed-auth throttle; `/proxy` only fetches https allowlisted hosts, plain fetches connect only to public addresses (SSRF, DNS rebinding) and re-check the allowlist on each of at most 3
redirects; `/ai/chat` only to exact `AI_ALLOW_BASE_URLS`; logs never contain headers or bodies; unauthenticated requests 401, loopback and off-list URLs 403.

**Deployment decision (2026-12-14): the hub runs on a home server, published through Pangolin** (VPS edge, WireGuard tunnel via Newt). Inbound requests arrive through the VPS; outbound fetches
leave from the home connection, which is what Cloudflare scores (a VPS-hosted hub cannot pass Neoseeker). Pangolin resource auth is off (the app cannot pass an SSO page), so the hub key is the only gate.
Memory cap 1536 MB (`HUB_MEM`; the 768 MB default leaves too little headroom for a cold Neoseeker challenge; `memswap_limit` follows it). Pangolin health checks must use `GET /healthz` over http: the hub
returns 404 on `/`, which marks the target unhealthy (503).

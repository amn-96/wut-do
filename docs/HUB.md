# Hub (self-hosted scraping server)

The app fetches guides on the device. The hub is optional: a small server that fetches with headless Chromium, caches raw pages and
images for all your devices, and gets past Cloudflare when a device can't. API reference and env vars: `docs/BACKEND_API.md`.

## Run it

`packages/server` ships as a Docker image (`Dockerfile` and `compose.yaml` at the repo root): Debian slim, Node 24, system Chromium,
non-root, read-only root filesystem.

```sh
docker compose build                            # from the repo root
mkdir -p data secrets && (umask 177; docker run --rm guide-shelf-hub keygen > secrets/api_keys.txt)
sudo chown 1000:1000 secrets/api_keys.txt       # owned by the container user (PUID, default 1000); skip if you are uid 1000
cp .env.example .env                            # TRUSTED_PROXY=1 behind a reverse proxy, CORS_ORIGINS, host port, PUID/PGID
docker compose up -d                            # listens on 127.0.0.1:8787 only
```

Every endpoint needs `Authorization: Bearer <key>`. Fetches are limited to the guide and image hosts, and rate limits and failed-auth
throttling are built in.

Raw upstream pages and images are cached in `./data` (mounted at `/data`; `DATA_DIR`), shared by all devices, with no size cap:
`GET`/`DELETE /api/v1/cache` to inspect or purge.

## Connect the app

In the app, open Settings > Connections and set the hub URL and API key, or pair (below). Settings > Fetch mode picks between device
first with hub fallback (default) and hub only.

To add a device without copying the admin key, create a pairing code (valid 10 minutes, single use) and enter it under Pairing code:

```sh
curl -X POST -H "Authorization: Bearer <admin key>" https://<hub>/api/v1/pair/code
```

Each device gets its own key and shows up by name in `GET /api/v1/devices` and the logs; `DELETE /api/v1/devices/<id>` revokes it.
Paired devices are stored in `devices.json` under `DATA_DIR`.

## Reverse proxy and keys

Put it behind your TLS reverse proxy (Caddy, nginx, Traefik, Pangolin...) pointing at `127.0.0.1:8787`, then use the public https URL in
the app. Rotate a key by adding a second line to `api_keys.txt`, switching the app, deleting the old line and `docker compose restart hub`.

The proxy must pass `X-Forwarded-For` and `TRUSTED_PROXY` must equal the number of proxies in front, or all clients share one rate limit.

## Container hardening

All capabilities are dropped except `SYS_CHROOT`, with `no-new-privileges`, a 768 MB memory cap, and the Chromium sandbox on (via
`seccomp-chromium.json`, Playwright's profile: Docker's default plus user-namespace syscalls). If your host forbids unprivileged user
namespaces, set `CHROMIUM_SANDBOX=0` in `.env` and drop the `seccomp=` and `cap_add` lines. yt-dlp is not in the image.

## Where to host it

Cloudflare is harsher on datacenter IPs: from a VPS, GameFAQs works and Neoseeker stays on its challenge page (403); from a home
(residential) IP both work. See `docs/ARCHITECTURE.md` and `docs/findings/2026-12-cloudflare.md`.

## Admin page

Open the hub's own URL in a browser: enter an admin key once, then search games, pre-cache guides into the hub's cache, and see cache size
(with purge), request metrics, paired devices (list, revoke, generate a pairing code) and the runtime settings. The page does not show
guides. Develop it with `npm run dev:hub -w @wutdo/web` against `npm run dev:server` (the server serves the built copy from
`packages/web/dist-hub`, `npm run build:hub -w @wutdo/web`).

## This repo's deployment (home server behind Pangolin)

- `.forgejo/workflows/cicd.yml`: on push to `main`, after typecheck, tests and a test image build, the repo is rsynced to
  `/srv/wutdo-hub` (keeping `.env`, `secrets/` and `data/` there, with `PUID=1000`, `PGID=1002` for the deploy group) and
  rebuilt with compose.
- Publish the port on a LAN address Newt can reach (in `.env`: `HUB_BIND=192.168.1.10`, `HUB_PORT=8797`, `HUB_MEM=1536m`; not
  `0.0.0.0`) and set `TRUSTED_PROXY=1`.
- Create the Pangolin resource with its own authentication turned off: the app cannot pass an SSO page, so the hub key is the only gate
  (use a long key from `keygen`). Home egress is what lets Neoseeker pass Cloudflare.

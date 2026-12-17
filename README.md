# Game Guide Duo

Self-hostable, privacy-respecting game guide browser/reader. Prototype: web frontend first, Android (Capacitor) later.
Inspired by Pixel Guide / Pocket Codex. See `docs/ARCHITECTURE.md`.

```sh
npm install
npm test                  # core unit tests (reflow, TOC, AI client)
API_KEYS=$(npm run -s keygen -w @game-guide-duo/server) npm run dev:server   # http://127.0.0.1:8787 (needs a key; see Hub)
npm run dev:web           # http://localhost:5173
```

Android app (Capacitor, `packages/web/android`), for handhelds such as the Retroid Pocket Duo:

```sh
export JAVA_HOME=/opt/homebrew/opt/openjdk@21/libexec/openjdk.jdk/Contents/Home ANDROID_HOME=/opt/homebrew/share/android-commandlinetools PATH=/opt/homebrew/opt/openjdk@21/bin:$ANDROID_HOME/platform-tools:$PATH
adb connect 192.168.1.30:5555
npm run android           # build web, sync, assemble debug APK, adb install -r (ADB_SERIAL overrides the device)
```

The app fetches on the device by default (Settings > Fetch mode; a hidden WebView for the Cloudflare sites) and falls back to the server when a Server URL is set; "Server only" skips the device path. Its page origin is `http://localhost`, so start the server with
`HOST=0.0.0.0 CORS_ORIGINS=http://localhost API_KEYS=<key>` (add `CHROMIUM_PATH=...`), and set Settings > Server URL and Server API key in the app (default URL `http://192.168.1.20:8787`). The Android Back button goes one level up (reader panel, reader, Add Game / Settings, home).

Status: GameFAQs (TXT guides, maps, ranked search and top-3 guide picks) and Neoseeker (TXT and HTML guides, gallery maps, multi-page wiki
walkthroughs) work end to end: search, guide list, reader (text as authored with the author's own contents list, optional rewrap; multi-page
guides as pages or one continuous scroll; find in every guide; text size controls; remembers your place), and an offline library (IndexedDB)
that saves guides with their images (grouped by game, last read first, pins, finished games, bookmarks, re-download, storage use).
Core text tooling, AI client and RetroAchievements client work. Zelda Dungeon is a stub.
The target sites sit behind Cloudflare and need a real browser engine, so the server fetches them with headless Chromium
(`CHROMIUM_PATH=/path/to/chrome npm run dev:server`). See `docs/ARCHITECTURE.md`.

## Hub (self-hosted scraping server)

`packages/server` ships as a Docker image (`Dockerfile` and `compose.yaml` at the repo root) (Debian slim, Node 24, system Chromium, non-root, read-only root filesystem) that the app pairs with by URL and API key. Every
endpoint needs `Authorization: Bearer <key>`; fetches are limited to the guide/image hosts; rate limits and failed-auth throttling are built in. Details and env: `docs/BACKEND_API.md`.

```sh
docker compose build                            # from the repo root
mkdir -p data secrets && (umask 177; docker run --rm guide-shelf-hub keygen > secrets/api_keys.txt)
sudo chown 1000:1000 secrets/api_keys.txt       # owned by the container user (PUID, default 1000); skip if you are uid 1000
cp .env.example .env                            # TRUSTED_PROXY=1 behind a reverse proxy, CORS_ORIGINS, host port, PUID/PGID
docker compose up -d                            # listens on 127.0.0.1:8787 only
```

Raw upstream pages and images are cached in `./data` (mounted at `/data`; `DATA_DIR`), shared by all devices, with no size cap: `GET`/`DELETE /api/v1/cache` to inspect or purge.

To add a device without copying the admin key, create a pairing code (valid 10 minutes, single use) and enter it in the app under Settings > Connection > Pairing code:

```sh
curl -X POST -H "Authorization: Bearer <admin key>" https://<hub>/api/v1/pair/code
```

Each device gets its own key and shows up by name in `GET /api/v1/devices` and the logs; `DELETE /api/v1/devices/<id>` revokes it. Paired devices are stored in `devices.json` under `DATA_DIR`.

Put it behind your TLS reverse proxy (Caddy, nginx, Traefik, Pangolin...) pointing at `127.0.0.1:8787`, then in the app set Settings > Server URL to the public
https URL and Server API key to a line from `api_keys.txt`. Rotate a key by adding a second line, switching the app, deleting the old line and `docker compose restart hub`.
The proxy must pass `X-Forwarded-For` and `TRUSTED_PROXY` must equal the number of proxies in front, or all clients share one rate limit. The container runs with all capabilities
dropped except `SYS_CHROOT`, `no-new-privileges`, a 768 MB memory cap, and the Chromium sandbox on (via `seccomp-chromium.json`, Playwright's profile: Docker's default plus user-namespace syscalls).
If your host forbids unprivileged user namespaces, set `CHROMIUM_SANDBOX=0` in `.env` and drop the `seccomp=` and `cap_add` lines. yt-dlp is not in the image.
Cloudflare is harsher on datacenter IPs: from a VPS, GameFAQs works and Neoseeker stays on its challenge page (403); from a home (residential) IP both work; see `docs/ARCHITECTURE.md`.

Open the hub's own URL in a browser for its admin page: enter an admin key once, then search games, pre-cache guides into the hub's cache, and see cache size (with purge), request metrics, paired devices (list, revoke, generate a pairing code) and the runtime settings.
The page does not show guides. Develop it with `npm run dev:hub -w @game-guide-duo/web` against `npm run dev:server` (the server serves the built copy from `packages/web/dist-hub`, `npm run build:hub -w @game-guide-duo/web`).

The home-server deployment is `.forgejo/workflows/cicd.yml`: on push to `main`, after typecheck, tests and a test image build, the repo is rsynced to
`/srv/wutdo-hub` (keeping `.env`, `secrets/` and `data/` there, with `PUID=1000`, `PGID=1002` for the deploy group) and rebuilt with compose.

Home server behind Pangolin: publish the port on a LAN address Newt can reach (in `.env`: `HUB_BIND=192.168.1.10`, `HUB_PORT=8797`, `HUB_MEM=1536m`; not `0.0.0.0`) and set `TRUSTED_PROXY=1`. Create the Pangolin
resource with its own authentication turned off: the app cannot pass an SSO page, so the hub key is the only gate (use a long key from `keygen`). Home egress is what lets Neoseeker pass Cloudflare.

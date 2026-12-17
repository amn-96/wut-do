<p align="center"><img src="docs/branding/4-pixel-crossroads.svg" width="128" alt="WutDo icon: a pixel-art signpost at a fork in the road"></p>

<h1 align="center">WutDo</h1>

<p align="center">A selfhost-friendly offline game guide reader for Android handhelds. For when you're stuck and the answer is in a 2004 text FAQ.</p>

Inspired by Pixel Guide and Pocket Codex, WutDo retrieves walkthroughs from sites like GameFAQs, Neoseeker and Zelda Dungeon, and saves them for offline viewing at any time. Dual-screen or single-screen device friendly: it's built for landscape handhelds like the Retroid Pocket Duo and AYN Thor, with the game on one screen and the guide on the other. No account; your library lives on your device.

## The twist?

WutDo was built to be self-hosted, and to get past the limits other apps put on you.

- **Your own WutDo Hub.** Every guide you scrape is saved on the hub, so you can (nearly) instantly send it to your other devices and keep your progress backed up.
- **Your own AI models.** Connect any OpenAI-compatible endpoint, local models included, for guide summaries. RAG-powered questions about a guide's content are *coming soon*.
- **Your own RomM server.** Get rich artwork and find guides for the games straight from your library.

The app works fine on its own. In my opinion the parts I use most get unlocked by these personal integrations, and there will be more as I think of them.

This is meant as a DIY-friendly alternative, not a competitor to the apps that inspired it.

## Quickstart

1. Install the app (see [Build the app](#build-the-app)) and open it. You don't need a hub, an account or any setup.
2. Tap **Add Game**, search for a game, and pick a source. WutDo downloads the guide and saves it with its images.
3. Tap the game on Home to read. Your place is remembered, and everything works offline.

On its own, the app fetches guides from the device, using a hidden WebView to get through Cloudflare. That's slower, and it can break when a site changes. A hub is more reliable because a server has more freedom to drive a headless browser. To add one, see [Hub quickstart](#hub-quickstart).

## Features

- **One-tap scraping.** Pick a game and a source and WutDo downloads the guide: no browsing to the website. It's more reliable with a hub, because the server can drive headless browsers.
- **Offline library.** Guides are saved with their images, grouped by game with box art. Pin games, mark them finished, queue downloads in the background, and back up or restore everything as a file.
- **A reader built for handhelds.** Text guides as the author wrote them, with the author's own contents list, or rewrapped to fit the screen. Find in the whole guide, bookmarks, and it remembers your place. Drag the scrollbar to jump between chapters.
- **Easy on the eyes.** Paper, grey and OLED-black backgrounds, per-screen brightness, and chrome that hides when idle to spare OLED panels. Material You colors, light and dark.
- **AI summaries** (optional): ask "where am I, what do I do next?" and get the key items and steps for the section you're reading. Summaries are saved per guide.
- **RomM** (optional): browse your RomM library with box art and jump to its guides.

## Hub features

The hub is a small self-hosted server (one Docker container) that fetches with headless Chromium and keeps a copy of every guide it has seen.

<p align="center"><img src="docs/media/hub-cache-demo.gif" width="720" alt="The same Zelda Dungeon walkthrough downloaded twice at 3x speed, side by side: scraped from the site it takes 47.1 seconds, from the hub's ready-made copy 2.9 seconds"></p>

- **Ready-made copies.** After a device downloads a guide, the hub builds a ready-to-use copy. Your other devices unpack it instead of scraping, which is the 47 s against 3 s above, and the sites are only hit once.
- **Available on the Hub.** Guides on the hub show on Home with a cloud badge. Tap one to get it, or upload a guide you've already saved.
- **Gets past Cloudflare.** A real Chromium behind your own IP handles the sites that block plain requests.
- **Fetch modes.** Auto uses the hub when it answers and offers to download on the device when it doesn't. On device and Server only never fall back.
- **Devices and admin page.** Pair each device with a one-time code, so it gets its own key you can revoke. Open the hub in a browser to pre-cache guides, see cache size and manage devices.
- Hardened by default: read-only container, dropped capabilities, rate limits and an allowlist of hosts.

### Hub quickstart

You need Docker. The hub builds from this repository:

```sh
git clone <this repo> wutdo && cd wutdo
cp .env.example .env
mkdir -p data secrets
docker compose up -d --build
docker compose logs hub     # first start prints your admin key
```

Then put it behind your reverse proxy and enter its URL and key in the app under Settings > Connections. [Hub guide](docs/HUB.md) covers the proxy, pairing devices and where to host it.

> [!WARNING]
> **THIS APP IS IN BETA.** Expect unrefined UI, bugs, and things not working as you might expect. If you'd like to help me find issues and fix them (I can't test everything!), please do download it. Otherwise, download it knowing it's not going to be perfect.

## Currently implemented

- **Guide sources**
  - GameFAQs: ranked game search, top guide picks, text guides, maps.
  - Neoseeker: text and HTML guides, map galleries, multi-page wiki walkthroughs.
  - Zelda Dungeon: walkthroughs with their images.
  - RomM: your own library, with box art.
- **Reader:** author's contents list, rewrap, find, bookmarks, remembered position, text size, scrollbar chapter jumping, image lightbox, three backgrounds, per-screen brightness, OLED burn-in protection.
- **Library:** per-game records, pins, finished, New badges, re-download, background download queue, storage use, backup and restore.
- **AI summaries:** any OpenAI-compatible endpoint, saved per guide, key items as tappable chips.
- **Hub:** device pairing, archives, admin page, Auto / On device / Server only fetch modes.

Not yet: gamepad navigation, RetroAchievements, YouTube walkthroughs, asking questions about a guide. See [the roadmap](docs/ROADMAP.md).

## Build the app

Release APKs are coming; for now you build it yourself. You need Node (24 is what CI and the hub image use), JDK 21 and the Android SDK.

```sh
npm install
export JAVA_HOME=/path/to/jdk-21 ANDROID_HOME=/path/to/android-sdk   # Homebrew: openjdk@21, android-commandlinetools
adb connect <device-ip>:<port>     # wireless debugging, or plug in over USB
npm run android                    # builds the web app, syncs, assembles a debug APK, adb install -r (ADB_SERIAL picks the device)
```

## Develop

```sh
npm run dev:web        # the app in a browser, http://localhost:5173
npm test               # core and server tests
npm run typecheck
```

Optionally run the hub locally (headless Chromium for Cloudflare sites):

```sh
API_KEYS=$(npm run -s keygen -w @wutdo/server) CHROMIUM_PATH=/path/to/chrome npm run dev:server   # http://127.0.0.1:8787
```

The Android app's page origin is `http://localhost`, so to reach a dev hub from the device start it with
`HOST=0.0.0.0 CORS_ORIGINS=http://localhost`, then set the URL and key in Settings > Connections.

Code layout: `packages/core` holds all the logic (providers, content layer, cache, reader text tooling) with no platform dependencies;
`packages/web` is the React UI and Capacitor shell; `packages/server` is the optional hub. Each guide site is one folder under
`packages/core/src/providers/`.

## Docs

- [Architecture](docs/ARCHITECTURE.md): providers, the content layer, fetching and Cloudflare findings.
- [Design](docs/DESIGN.md): the visual system. [Guiding principles](docs/APP_GUIDING_PRINCIPLES.md): what the app is for.
- [Hub](docs/HUB.md): running the self-hosted server. [Hub API](docs/BACKEND_API.md).
- [Roadmap](docs/ROADMAP.md). [Test fixtures](docs/FIXTURES.md). [Branding](docs/branding/): the icon and its generator.

## Being a good guest

Guides belong to their authors and sites. WutDo loads one page at a time per site (images a few at a time), caches everything it
downloads, and only fetches what you ask for. Please keep it that way.

## License

[AGPL-3.0](LICENSE). If you run a modified hub for other people, offer them its source.

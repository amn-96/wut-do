<p align="center"><img src="docs/branding/4-pixel-crossroads.svg" width="128" alt="WutDo icon: a pixel-art signpost at a fork in the road"></p>

<h1 align="center">WutDo</h1>

<p align="center">A game guide reader for retro handhelds. For when you're stuck and the answer is in a 2004 text FAQ.</p>

WutDo finds walkthroughs on GameFAQs, Neoseeker and Zelda Dungeon, saves them to your device, and shows them in a reader built for
landscape handhelds like the Retroid Pocket Duo and AYN Thor: game on one screen, guide on the other. No account; your library lives
on the device. Inspired by Pixel Guide and Pocket Codex.

It's an Android app (Capacitor) and an early personal project, tested on the Retroid Pocket Duo.

## Features

- **Guide sources**
  - GameFAQs: ranked game search, top guide picks, text guides, maps.
  - Neoseeker: text and HTML guides, map galleries, multi-page wiki walkthroughs.
  - Zelda Dungeon: walkthroughs with their images.
  - RomM: browse your own RomM library with box art and jump to its guides.
- **Reader**
  - Text guides as the author wrote them, with the author's own contents list, or rewrapped to fit the screen.
  - Find in the whole guide, bookmarks, and it remembers your place.
  - Drag the scrollbar to jump between chapters.
  - Paper, grey and OLED-black backgrounds, per-screen brightness, and chrome that hides when idle to spare OLED panels.
- **Offline library**
  - Guides are saved with their images and grouped by game, with box art.
  - Pin games or mark them finished, queue downloads in the background, and back up or restore everything as a file.
- **AI summaries** (optional): ask "where am I, what do I do next?" and get the key items and steps for the section you're reading,
  from any OpenAI-compatible endpoint, including a local model. Summaries are saved per guide.
- **Fetching**: the device fetches guides itself, using a hidden WebView for Cloudflare-protected sites. An optional
  [self-hosted hub](docs/HUB.md) can fetch and cache for all your devices, and keeps ready-made copies of guides it has seen.
- **Look**: Material You colors, light and dark, built for a 640x480 landscape screen.

<p align="center"><img src="docs/media/hub-cache-demo.gif" width="720" alt="The same Zelda Dungeon walkthrough downloaded twice at 3x speed, side by side: scraped from the site it takes 47.1 seconds, from the hub's ready-made copy 2.9 seconds"></p>

Not yet: gamepad navigation, RetroAchievements, YouTube walkthroughs. See [the roadmap](docs/ROADMAP.md).

## Build and install

There are no release builds yet. You need Node (24 is what CI and the hub image use), JDK 21 and the Android SDK.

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

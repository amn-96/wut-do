<p align="center"><img src="docs/branding/4-pixel-crossroads.svg" width="128" alt="WutDo icon: a pixel-art signpost at a fork in the road"></p>

<h1 align="center">WutDo</h1>

<p align="center">A selfhost-friendly offline game guide reader for Android handhelds. For when you're stuck and the answer is in a 2004 text FAQ.</p>

WutDo retrieves walkthroughs from sites like GameFAQs, Neoseeker and Zelda Dungeon, and saves them for offline viewing at any time. Dual-screen or single-screen device friendly.

Inspired by Game Twin, Pixel Guide, and Pocket Codex.

<p align="center">
  <img src="docs/media/home_screen_dark.png" width="45%" alt="WutDo library in dark theme, showing guide cards with box art">
  <img src="docs/media/home_screen_light.png" width="45%" alt="WutDo library in light theme, showing guide cards with box art">
</p>

<p align="center">
  <img src="docs/media/ex_zeldaswitch_duo.png" width="80%" alt="Guide reader on a dual-screen handheld: game on top screen, walkthrough chapter on bottom screen">
</p>

> [!WARNING]
> **THIS APP IS IN BETA.** Expect unrefined UI, bugs, and things not working as you might expect. If you'd like to help me find issues and fix them (I can't test everything on my own!), please download it and feel free to file issues to your heart's content, providing logs if possible. Otherwise, download it knowing it's not going to be perfect (still file an issue if you hit a problem please).

## Features

- **One-tap scraping.** Pick a game and a source, and it just works™️.
- **Offline library.** Guides saved with images and box art; pin, finish, queue and back up.
- **A reader built for handhelds.** Custom brightness, scrollbar chapter jumping, bookmarks, find, tap-to-enlarge images, rewrap and remembered position.
- **Overlay.** Float your guide over the game, chat-head style.
- **Pokédex.** Stats, moves, evolutions and more, per game ([details](docs/sources_and_providers/pokedex.md)).
- **Easy on the eyes.** Themes including Material You, paper, grey and OLED-black backgrounds, low performance mode and burn-in protection.
- **AI summaries** (optional). Key items and steps for where you are.
- **Smart Guide Search** (optional). Ask a question, get an answer linked to the guide.
- **WutDo Hub** (optional). Your own scrape, cache and sync server.
- **RomM** (optional). Guides and artwork from your library.
- **RetroAchievements** (optional). Achievements and set guides.

### Guide sources

- GameFAQs: ranked game search, top guide picks, text guides, maps.
- Neoseeker: text and HTML guides, map galleries, multi-page wiki walkthroughs (might be slow).
- Zelda Dungeon: walkthroughs with their images.
- Bulbapedia: Pokémon walkthroughs with their images.
- Steam: top rated community guides with their images, no account needed.
- Pixel Guides and the RetroAchievements set guides.
- RomM: your own library, with box art.

### The twist?

WutDo was built to be self-hosted, and enable some features I personally wanted. It currently supports the following integrations. 

- **WutDo Hub.** Runs on your own server and works with your device for a seamless download experience. Every guide you scrape is cached on the hub, so you can (nearly) instantly send it to your other devices without hammering guide sites, keep your progress backed up, and read your guides cross-platform in its installable web app. This is actually the first thing I designed when I started looking into my own spin on the offline guide apps because I really wanted a 'central server' type of thing for this content. I've got a few more ideas on what to do with this.

- **Local AI models.** Connect any OpenAI-compatible endpoint for guide summaries and questions. Features are designed to work with smaller local AI models (primarily tested: Gemma 4 12B, Qwen3.6-35B-A3B). Add an embedding model to ask questions like "where do I find this item" and get an answer from the guide, with links to the spots it came from. I recommend [EmbeddingGemma 300M](https://huggingface.co/google/embeddinggemma-300m): it's what this was tested with, it finds the right passages, and it's light enough to run on a CPU.

  - **AI summaries:** Hit that stupid AI button, pick Help, and it'll look at where you are and figure out the key items to get and the steps to follow to complete the section of the game you're on. Every summary you ask for is saved for ~~your embarrassment at asking for help~~ posterity. API keys are BYOB.
  - **Smart Guide Search (RAG):** Answers are saved next to your summaries, so you can reopen them offline.

    > Smart Guide Search can generate its embeddings on-device using EmbeddingGemma 2, so you can have fully offline smart search (without the LLM summary). NPU acceleration is supported on Snapdragon chips like the SD 8 Elite. Requires a separate download (~300MB).

  <p align="center"><img src="docs/media/guide_search_pwa.png" width="80%" alt="Smart Guide Search in the hub's web app on a tablet: a question about the Ancestor's Cave of Rest, the answer, and the guide passages it came from"><br><em>Smart Guide Search in the hub's installable web app, on a tablet</em></p>

- **Your own RomM server.** Get rich artwork and find guides for the games straight from your library. Games without RomM artwork get [libretro-thumbnails box art](#box-art).

- **RetroAchievements.** Log in to see a game's achievements and grab its set guide. Long-press a game to open them. It also fills in box art neither RomM nor libretro-thumbnails has, and set guides show up in search even without a login.

The app works fine on its own. In my opinion the parts I use most get unlocked by these personal integrations, and there will be more as I think of them.

This is meant as a DIY-friendly alternative offline reader. I've developed the app so far based on what *I* wanted to do with it and what *I* host. If you find these things useful, great!

### Planned and ideas

- RetroAchievements: achievements dropped in the guide near where they can be completed? maybe?
- (needs the hub) backups
- more guide sources? (active WIP)
- launcher integrations? For example, use Cocoon to launch a game on the bottom screen and this app will then launch that game's guide on the top screen if you have it.

Not yet: gamepad navigation, YouTube walkthroughs. See [the roadmap](docs/ROADMAP.md).

## Hub features

The hub is a small self-hosted app (one Docker container) that fetches guides with headless Chromium, caches them, and serves the installable web app (PWA), so you can read on an iPhone, iPad or PC too.

<p align="center"><img src="docs/media/hub-cache-demo.gif" width="720" alt="The same Zelda Dungeon walkthrough downloaded twice (video at 3x speed). On the left, the app took 47.1 seconds to scrape from Zelda Dungeon. On the right, the hub delivered a ready-made copy in 2.9 seconds. 16x faster."></p>

- **Ready-made copies.** After a device downloads a guide, the hub builds a ready-to-use copy. On some big guides like image-heavy examples from Zelda Dungeon, the hub can deliver you the goods 16x faster than scraping it. So, pull it down once and you'll always have it. Respectful to the site owners and faster for you!
- **Available on the Hub.** Guides on the hub show on Home with a cloud badge. Tap one to get it, or upload a guide you've already saved. Think of this like a very basic cloud sync. 
- **Pick up where you left off.** Your place, bookmarks, AI summaries and searches sync between devices and the hub's web app. You can turn it off per game from its menu.
- **Handles browser-only sites.** A real Chromium behind your own IP handles the sites that block plain requests 
- **Fetch modes.** Auto, Server, and Device. Auto mode currently uses the hub when it answers and can fallback to the device. It'll normally work in tandem with the webview hax on the android app-side to get you trouble-free one-tap guide downloads (I've tested this on cloudflare challenges on Zelda Dungeon and it worked well). 
- **Web app.** Open `/app/` on your hub and install it on an iPhone, iPad, PC, whatever runs a PWA. Same library, reader, AI features and offline reading, minus the Android-only stuff (overlay, system brightness, Material You).
- **Set up integrations once.** Put your RomM, RetroAchievements and AI details in the hub's `.env` and every connected device picks them up.
- **Devices and admin page.** Pair each device with a one-time code, so it gets its own key (revokable from the hub). The admin page at your hub's address shows cache use and metrics, manages devices, archived guides and settings. The `wh` command on the hub's host [builds archives from its cache](docs/hub/setup.md#wh-guides-from-the-command-line).
- Hardened by default: read-only container, dropped capabilities, rate limits and an allowlist of hosts.

## Install

Download the latest APK from the [releases page](https://github.com/amn-96/wut-do/releases) and install it. It needs Android 8.0 or newer and is tested on Android 16 (Retroid Pocket Duo).

### Build it yourself

You need Node (24 is what CI and the hub image use), JDK 21 and the Android SDK.

```sh
npm install
export JAVA_HOME=/path/to/jdk-21 ANDROID_HOME=/path/to/android-sdk   # Homebrew: openjdk@21, android-commandlinetools
adb connect <device-ip>:<port>     # wireless debugging, or plug in over USB
npm run android                    # builds the web app, syncs, assembles a debug APK, adb install -r (ADB_SERIAL picks the device)
```

## Quickstart

1. Install the app (see [Install](#install)) and open it.
2. Tap **Add Game**, pick a source, and search for a game. The app will download it in the background. That's it!
3. Go back to the main screen and tap the game to open the guide.

On its own, the app fetches guides on-device, using a hidden WebView for the sites that need a real browser. Be warned, it's a bit hacky, and it *may* break. So far so good in my testing on my three android devices.

A hub is more reliable because a server has more freedom to drive a headless browser. To add one, see [Hub quickstart](#hub-quickstart).

### Hub quickstart

You need Docker with the compose plugin. The image is published for amd64 and arm64, so there's nothing to clone or build:

```sh
mkdir wutdo-hub && cd wutdo-hub
raw=https://raw.githubusercontent.com/amn-96/wut-do/main
curl -fsSLO $raw/compose.hub.yaml -O $raw/packages/server/seccomp-chromium.json -o .env $raw/.env.example
mkdir -p data                                   # must be writable by uid 1000, or set PUID/PGID in .env
# set HUB_USER and HUB_PASSWORD in .env to log in to the admin page and web app
docker compose -f compose.hub.yaml up -d
docker compose -f compose.hub.yaml logs hub     # first start prints your admin key
```

Then put it behind your reverse proxy (it only answers over https) and enter its URL and key in the app under Settings > Hub. The [Hub guide](docs/hub/setup.md) covers the proxy, pairing devices, updating, building from source and where to host it.

## Box art

Box art comes from the [libretro-thumbnails](https://github.com/libretro-thumbnails/libretro-thumbnails) project and its contributors. The art itself belongs to each game's developers and publishers.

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

The hub only accepts plain http from the machine it runs on. To reach a dev hub from an Android device, run
`adb reverse tcp:8787 tcp:8787`, then set the URL to `http://127.0.0.1:8787` and the key in Settings > Hub.

Code layout: `packages/core` holds all the logic (providers, content layer, cache, reader text tooling) with no platform dependencies;
`packages/web` is the React UI and Capacitor shell; `packages/server` is the optional hub. Each guide site is one folder under
`packages/core/src/providers/`.

## Docs

A lot of the planning docs are AI-generated I have not cleaned these up yet. You've been warned. 

- [Docs index](docs/README.md): where to find everything.
- [Architecture](docs/ARCHITECTURE.md). [Sources](docs/sources_and_providers/README.md). [Design](docs/design_layout/principles.md).
- [AI features](docs/features/ai.md): summaries and search. [Guide search](docs/features/guide_search.md): how the RAG works.
- [Pokédex](docs/sources_and_providers/pokedex.md): data source, corrections, limits and attribution.
- [Hub](docs/hub/setup.md): running the self-hosted server. [Hub API](docs/hub/api.md).
- [Roadmap](docs/ROADMAP.md). [Test fixtures](docs/testing/fixtures.md). [Branding](docs/branding/): the icon and its generator.

## Disclosures

### AI

This is obviously heavily AI-assisted. I am not a seasoned android app developer. I do a lot of python coding for work (physics simulation) so I know the fundamentals but not this language or area of expertise. I did learn a lot about web scraping spinning this up.

### Project State and Plans
This is currently in early beta stage, so I haven't spend the usual time I do to clean things up like with my other projects yet. Expect issues and some slop-docs (with the exception of this readme, which will always be handwritten.). More importantly, I've written this app to give me the features that I wanted out of other apps that they couldn't give me. It's functional -- I've been using this exclusively for the last week or so and I have a vision for where it's gonna go.

### Testing and Verification
The dev and performance target for this app is the Retroid Pocket Duo. I have a couple other android devices I'll test it on a little. Initial looks on the Odin 3 and RG476h (GammaOS) seem to have held up well. Testing will primarily be on the Duo and Odin 3 as these are my main devices. 

## Third-party components

- **Bulbapedia walkthroughs**, fetched on request and not part of the app: text by [Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Bulbapedia:Copyrights) editors, [CC BY-NC-SA 2.5](https://creativecommons.org/licenses/by-nc-sa/2.5/).
- **Qualcomm AI Engine Direct (QNN) runtime**, for NPU acceleration on Android: © Qualcomm Technologies, Inc., proprietary, redistributed in object code under the Qualcomm AI Stack License, which is `LICENSE.pdf` inside [the package](https://repo1.maven.org/maven2/com/qualcomm/qti/qnn-runtime/2.53.0/) ([notices](licenses/qualcomm-qnn-notice.txt)). The APK carries its Hexagon libraries (Skels); the app downloads the rest on request from Qualcomm's Maven Central release. It is not covered by WutDo's AGPL license.
- **LiteRT and LiteRT-LM** (Google), Apache 2.0; their native libraries are downloaded on request.
- **[PokéAPI](https://github.com/PokeAPI/pokeapi)** data for the Pokédex, under its [BSD 3-Clause license](packages/web/src/pokeapi-license.txt). Sprites are from [PokeAPI/sprites](https://github.com/PokeAPI/sprites); the images are © Nintendo, Creatures Inc. and GAME FREAK Inc. Pokémon and Pokémon character names are trademarks of Nintendo.
- **EmbeddingGemma 2** (Google), Apache 2.0, downloaded on request and not part of the APK.

## License

[AGPL-3.0](LICENSE). If you run a modified hub for other people, offer them its source.

**Additional permission under GNU AGPL version 3, section 7:** if you modify this program, or any covered work, by linking or combining it with the Qualcomm AI Engine Direct (QNN) runtime libraries, the licensors grant you additional permission to convey the resulting work. Those libraries remain under [Qualcomm's own license](#third-party-components).

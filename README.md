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

  <p align="center"><img src="docs/media/guide_search_demo.webp" width="80%" alt="Searching a Pokémon walkthrough for the first gym badge, jumping to the cited passage, then to the gym leader's battle table"><br><em>Smart Guide Search on an AYN Odin 3, in real time, with on-device embeddings</em></p>

- **Your own RomM server.** Get rich artwork and find guides for the games straight from your library. Games without RomM artwork get [libretro-thumbnails box art](docs/sources_and_providers/romm_and_box_art.md).

- **RetroAchievements.** Log in to see a game's achievements and grab its set guide. Long-press a game to open them. It also fills in box art neither RomM nor libretro-thumbnails has, and set guides show up in search even without a login.

The app works fine on its own. In my opinion the parts I use most get unlocked by these personal integrations, and there will be more as I think of them.

This is meant as a DIY-friendly alternative offline reader. I've developed the app so far based on what *I* wanted to do with it and what *I* host. If you find these things useful, great!

See [the roadmap](docs/ROADMAP.md) for what's planned.

## Hub features

The hub is a small self-hosted app (one Docker container) that fetches guides with headless Chromium, caches them, and serves the installable web app (PWA), so you can read on an iPhone, iPad or PC too.

<p align="center"><img src="docs/media/hub-cache-demo.gif" width="720" alt="The same Zelda Dungeon walkthrough downloaded twice (video at 3x speed). On the left, the app took 47.1 seconds to scrape from Zelda Dungeon. On the right, the hub delivered a ready-made copy in 2.9 seconds. 16x faster."></p>

- **Ready-made copies.** On some big guides the hub can deliver you the goods 16x faster than scraping. Pull it down once and you'll always have it. Respectful to the site owners and faster for you!
- **Pick up where you left off.** Your place, bookmarks, AI summaries and searches sync between devices and the hub's web app.
- **Handles browser-only sites.** A real Chromium behind your own IP handles the sites that block plain requests.
- **Web app.** Same library, reader, AI features and offline reading, minus the Android-only stuff.

Everything else (pairing, admin page, integrations, hardening) is in the [Hub guide](docs/hub/setup.md).

## Install

Download the latest APK from the [releases page](https://github.com/amn-96/wut-do/releases) and install it. It needs Android 8.0 or newer and is tested on Android 16 (Retroid Pocket Duo). To build it yourself, see [Development](docs/development.md).

1. Open the app.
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

## Disclosures

### AI

This is obviously heavily AI-assisted. I am not a seasoned android app developer. I do a lot of python coding for work (physics simulation) so I know the fundamentals but not this language or area of expertise. I did learn a lot about web scraping spinning this up.

A lot of the planning docs are AI-generated I have not cleaned these up yet. You've been warned.

### Project State and Plans
This is currently in early beta stage, so I haven't spend the usual time I do to clean things up like with my other projects yet. Expect issues and some slop-docs (with the exception of this readme, which will always be handwritten.). More importantly, I've written this app to give me the features that I wanted out of other apps that they couldn't give me. It's functional -- I've been using this exclusively for the last week or so and I have a vision for where it's gonna go.

### Testing and Verification
The dev and performance target for this app is the Retroid Pocket Duo. I have a couple other android devices I'll test it on a little. Initial looks on the Odin 3 and RG476h (GammaOS) seem to have held up well. Testing will primarily be on the Duo and Odin 3 as these are my main devices. 

## Third-party components

Bulbapedia text (CC BY-NC-SA 2.5), PokéAPI data (BSD 3-Clause), LiteRT, LiteRT-LM and EmbeddingGemma 2 (Apache 2.0), and Qualcomm's QNN runtime (proprietary, not covered by WutDo's AGPL license; [notices](licenses/qualcomm-qnn-notice.txt)). Pokémon images and names belong to Nintendo, Creatures Inc. and GAME FREAK Inc. Details: [third-party code and data](docs/sources_and_providers/third_party.md).

## License

[AGPL-3.0](LICENSE). If you run a modified hub for other people, offer them its source.

**Additional permission under GNU AGPL version 3, section 7:** if you modify this program, or any covered work, by linking or combining it with the Qualcomm AI Engine Direct (QNN) runtime libraries, the licensors grant you additional permission to convey the resulting work. Those libraries remain under [Qualcomm's own license](#third-party-components).

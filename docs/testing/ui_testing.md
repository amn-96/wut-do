# Headless UI testing

`npm run ui-shots -w @wutdo/web` screenshots the home screen, Settings > Metadata Providers (top, and the Artwork card), Pokédex, a species' moves, reader, and the reader's Pokédex tab and moves in Chromium and WebKit, at 393x852 (phone) and 640x480 (handheld), both touch. It starts its own Vite server and seeds a Pokémon guide.

| Variable | Meaning |
|---|---|
| `UI_FONT_DIR` | Required. Folder with `android/` and `iphone/` font subfolders (below). |
| `UI_SHOTS_DIR` | Where screenshots go. Default: `wutdo-ui-shots` in the temp folder. |
| `CHROMIUM_PATH` | Chromium to use instead of the one `playwright-core` expects. |

Each run first copies in the Pokédex (`npm run pokedex`, see [Pokédex](../sources_and_providers/pokedex.md)). It needs Linux: fonts are selected through fontconfig.

## Fonts

The app asks for `system-ui` and `ui-monospace` (`packages/web/src/theme.css`).

| Engine stands for | UI text | Monospace |
|---|---|---|
| Android WebView (Chromium) | Roboto, the variable font Android ships | Droid Sans Mono, Android's `monospace` |
| iPhone Safari (WebKit) | Inter for SF Pro | DejaVu Sans Mono for SF Mono |

Apple's fonts can't be redistributed. Inter and DejaVu are close, but a line that only just fits on the iPhone shots may truncate on a phone, or the reverse.

## Not covered

Native Capacitor plugins, iPhone safe areas and Safari's toolbars, OEM system fonts and Android's font-size setting. Headless WebKit did not blur behind `.glass` panels, so judge those on a device.

## Provisioning a machine

With root: `npx playwright-core install --with-deps chromium webkit`, then fill `UI_FONT_DIR`. `scripts/ui-fonts.sh` does it on Debian trixie without root; by hand:

- `android/`: `Roboto-Regular.ttf` from [AOSP external/roboto-fonts](https://android.googlesource.com/platform/external/roboto-fonts/), `DroidSansMono.ttf` from [AOSP frameworks/base data/fonts](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/data/fonts/), `DejaVuSans*.ttf`, `NotoColorEmoji.ttf`
- `iphone/`: `Inter-*.otf` (`fonts-inter`), `DejaVuSansMono*.ttf` and `DejaVuSans*.ttf` (`fonts-dejavu-core`), `NotoColorEmoji.ttf` (`fonts-noto-color-emoji`)

### The dev container (no root)

`source scripts/ui-env.sh` sets everything (`~/android-dev/ui-env.sh` forwards to it; `ANDROID_DEV` moves the folder). Fonts come from `scripts/ui-fonts.sh`; the rest was built like this:

- Browsers: `npx playwright-core install chromium webkit` into `~/.cache/ms-playwright`.
- Chromium libraries: Debian packages unpacked with `dpkg-deb -x` into `~/android-dev/chromelibs/root`, with `env.sh` setting `LD_LIBRARY_PATH` and `CHROMIUM_PATH`.
- WebKit libraries: the same into `~/android-dev/webkitlibs/root`, then symlinked into `~/.cache/ms-playwright/webkit-*/minibrowser-wpe/sys/lib` (its launcher overrides `LD_LIBRARY_PATH`, so a new WebKit build needs the links again). `env.sh` points at the EGL drivers and skips Playwright's host check.
- Fonts: `~/android-dev/uifonts`. `ui-env.sh` writes `android.conf` there, which gives ad-hoc Chromium scripts the Android fonts.

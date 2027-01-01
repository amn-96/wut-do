# Development

## Build the Android app

You need Node (24 is what CI and the hub image use), JDK 21 and the Android SDK.

```sh
npm install
export JAVA_HOME=/path/to/jdk-21 ANDROID_HOME=/path/to/android-sdk   # Homebrew: openjdk@21, android-commandlinetools
adb connect <device-ip>:<port>     # wireless debugging, or plug in over USB
npm run android                    # builds the web app, syncs, assembles a debug APK, adb install -r (ADB_SERIAL picks the device)
```

## Run and test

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

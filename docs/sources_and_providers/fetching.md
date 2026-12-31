# Fetching

GameFAQs, Neoseeker and Zelda Dungeon need a real browser engine (Cloudflare). Everything else uses plain HTTP. Be gentle: requests are serialized per host, cached, and backed off after a 429 or 403. Challenge-solving services are not used.

## Who fetches

| Fetch mode | Path |
|---|---|
| Auto (default) | Hub first (`HubFirstHttpClient`); the device WebView for a 403 from the hub, and for everything while the hub is unreachable |
| On device | Device WebView only (`DeviceHttpClient` -> `BrowserFetcher`) |
| Server only | Hub only; no device fallback, no challenge prompt |

Only the three hosts in `BROWSER_HOSTS` (GameFAQs, Neoseeker, Zelda Dungeon) go through a browser engine. Everything else uses plain HTTP, including [Bulbapedia](bulbapedia.md).

## One request in Auto mode

1. The device asks the hub's `/proxy`. The hub's headless Chromium loads the page and waits up to 15 s for a challenge to clear itself. It has no way to ask a person, so a challenge that stays is a `403`.
2. Any answer but 403 is kept, including 404 and 5xx. The hub is only marked down when the call throws (unreachable): then the device does everything for 60 s.
3. A hub `403` sends that one request to the device WebView. The hub stays in use for the next request.
4. The device `BrowserFetcher` loads the page. A managed challenge often clears on its own in the WebView within 15 s, and nothing shows.
5. Still challenged after 15 s: the host's WebView is raised over the app and the user can tick the challenge (120 s limit, Cancel bar). Clearing it sets `cf_clearance` for the host, so later chapters usually pass without another prompt.
6. Cancelled, timed out or never reached: the device answers `403`.

The device keeps no retry loop on top of this. `BrowserFetcher` backs a host off after a 429 or 403 (2 s, doubling to 60 s), and the provider does not retry a page itself.

Pages the device fetches are not in the hub's cache, so the hub gets the same 403 the next time and the device handles it again. A guide scraped on-device is not archived by the hub for the same reason (it would have to scrape the site again).

## A blocked page does not fail the guide

A provider that reads a multi-page guide goes through `fetchPageOrSkip` (`providers/shared.ts`). A `blocked` error on one chapter produces a placeholder page (`missing: true`, text "Not downloaded.") and the loop continues. Other failures (404, 5xx, parse) still fail the download.

`ContentService` records the count as `missingPages` on the saved guide. The game menu shows "Retry N missing pages", which calls `retryPages(key)`:

- It asks the provider's `fetchPage(ref, page)` for each placeholder only, through the same Auto path above, so the user can be prompted again.
- A recovered page replaces its placeholder in place, and its images are saved. A page still blocked stays a placeholder.
- Image failures work the same way (`failedImages`, `retryImages`).

A provider that adds a multi-page loop implements `fetchPage` and builds each page with it, so the first download and the retry share one parser.

## Two clients, one fetcher

`FallbackHttpClient` (`core/src/http.ts`) combines the device and the hub. Both browser paths share `BrowserFetcher` (`core/src/browser.ts`); each platform only supplies a `BrowserDriver`: a hidden WebView on the device, Chromium on the hub. The hub cannot prompt, so a challenge it cannot clear is a 403.

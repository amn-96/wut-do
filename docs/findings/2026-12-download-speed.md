# Download speed (issue #7), 2026-12

Zelda Dungeon (ZD) downloads through the hub, driven by core's `ContentService` + `ZeldaDungeonProvider` + `ProxyHttpClient` against a local hub on the home server
(residential IP, headless Chromium, loopback to the hub, so no WAN latency in these numbers). Times are wall-clock seconds for the whole download; "pages" is the chapter phase,
"images" the image phase after it. Every row is a separate run; two or more runs per cell show the spread. Re-run after any change of host, IP or Chromium.

Workloads: **ALttP walkthrough** = 14 pages, 719 images (~4 MB, small PNGs; not "a few dozen"). **BotW Great Plateau** = 1 page, 83 images (3.8 MB JPEG/GIF).
**BotW full walkthrough** = 16 pages, 717 images (47 MB).

## What the code did

- Pages: ZD sleeps a fixed 1.5 s before every chapter, one at a time.
- Images: core runs 4 workers, but `browser.ts` `serialize` queued every request per host and each image opened a fresh Chromium page (`goto`, `body()`, close).
  Confirmed: client-observed latency per image was ~260-290 ms with 4 in flight, i.e. 4 x ~66 ms of serialized server time. Effective concurrency 1.
- Delivery: one HTTP request and one buffered response per resource (`ProxyHttpClient.get/getBytes`). Nothing is streamed or batched, and the hub never pushes.
- Hub rate limit: 30 burst, 60 per minute, per key and per IP. Image-heavy guides blow through it. Not in the issue, but the biggest correctness problem found (below).

## Before / after

Baseline = unchanged code, hub limits raised so the limiter does not interfere (`RATE_BURST=2000`). After = Chromium in-page image fetch, 4 per host, page delay 0.5 s.
No 403, 429, or challenge page in any row below.

| Workload | Run | Total | Pages | Images | Per image (client-seen, ms) |
|---|---|---|---|---|---|
| BotW Great Plateau | baseline 1 / 2 | 7.2 / 6.3 | 1.4 / 0.8 | 5.8 / 5.5 | 277 / 265 |
| BotW Great Plateau | after 1 / 2 | 2.4 / 1.6 | 1.7 / 0.8 | 0.7 / 0.8 | 55 / 37 |
| ALttP walkthrough | baseline 1 / 2 | 81.5 / 73.7 | 29.0 / 28.0 | 52.4 / 45.7 | 291 / 254 |
| ALttP walkthrough, 1.5 s delay | after 1 / 2 | 33.2 / 33.8 | 27.3 / 28.1 | 5.8 / 5.8 | 32 / 34 |
| ALttP walkthrough, 0.5 s delay | after 1 / 2 / 3 | 20.0 / 19.8 / 18.9 | 14.2 / 13.8 / 14.0 | 5.8 / 6.0 / 4.9 | 34 / 33 / 29 |
| BotW full walkthrough | baseline | 77.7 | 30.8 | 46.9 | 262 |
| BotW full walkthrough, 0.5 s delay | after 1 / default limits 1 / 2 | 23.7 / 28.0 / 23.4 | 15.3 / 17.7 / 15.7 | 8.3 / 10.4 / 7.7 | 47 / 60 / 43 |

Page loads themselves take 0.4-1.2 s each (mean ~0.5 s, first of a run up to ~1.1 s) before and after. The image phase dropped 8-9x; ALttP total 74-82 s down to 19-20 s.

### Hub rate limit (default 30 burst / 60 per min, unchanged code)

| Workload | Images saved | Result |
|---|---|---|
| BotW Great Plateau, one run | 31 of 83 | 52 images got `429`. `fetchAssets` treats a failed image as "leave remote", so the guide saved with missing images and no error |

A 717-image guide would sustain ~1 image per second at that limit. New defaults: burst 1000, 3000 per minute (50/s sustained). Full BotW twice in a row (30 s apart) on the new defaults
saved 717 of 717 both times. The limiter is per authenticated key; the real protection for the site is the per-host Chromium and the page delay, not this bucket.

### Image concurrency per host (ALttP, 719 images, 0.5 s delay, image phase only)

| In flight per host | Runs (s) |
|---|---|
| 2 | 11.7 / 11.3 |
| 4 (default) | 5.8 / 6.0 / 4.9 |
| 8 | 2.2 / 2.0 |

Scales linearly: each in-page fetch costs ~25-35 ms round trip through Playwright and base64. Kept at 4 (small, as asked). Images were never challenged at any concurrency tried; the
cost of 8 is only site politeness, tunable with `BROWSER_IMAGE_CONCURRENCY`.

### Page delay (ALttP, 14 pages per run)

| Delay | Runs | Challenges / 403 |
|---|---|---|
| 1.5 s (old) | 2 + 2 | 0 |
| 0.5 s | 3 ALttP + 3 BotW full (16 pages) + 4 more ALttP (concurrency tests) | 0 |

About 150 page loads at 0.5 s, about one chapter per second, across roughly 30 minutes with 30-60 s between runs; slowest page 1.2 s, none retried. That is what the delay is
for (ARCHITECTURE records that ~30 requests in a few minutes re-triggered challenges earlier; not reproduced at this rate from this IP). Lowered the ZD default to 0.5 s. Not tried below 0.5 s.
Caveat: measured through the hub only. The on-device WebView fetcher uses the same delay and was not measured; check it on the Duo. Neoseeker's 1.5 s is untouched.

## What changed and why

- **Images** (`packages/server/src/browser.ts`): `getBytes` runs `fetch()` in one kept-open page per host, parked on the warmed homepage, up to `BROWSER_IMAGE_CONCURRENCY` (4) at a time
  (`createGate`). It is Chromium's own network stack and cookie jar, so the TLS-bound `cf_clearance` still applies, over a kept-alive connection and with no page open/close.
  Page loads (`get`) stay serialized per host. Rejected: Playwright `context.request` also works for ZD images (83/83 `200`) but uses Node's TLS stack, which is the thing the clearance
  is bound to, so it would break for challenged resources such as GameFAQs maps; it was also slower than in-page fetch in a 83-image probe (2.0 s serial, 0.7 s at 4, vs 0.22 s and 0.11 s; the
  in-page numbers are partly warm connection reuse).
- **Rate limit defaults** raised as above.
- **ZD page delay** 1.5 s to 0.5 s.

## The issue's questions

- **How are downloads pulled from the hub?** One request per page and per image through `/api/v1/proxy`; the app queue runs pages one at a time, then images with 4 workers. The hub buffers each
  response whole. Nothing is streamed.
- **Streamed vs everything-then-one-payload?** Neither is worth building now. After the fix the hub spends ~10 ms per image and the image phase is 5-10 s for 700 images, against ~14 s of
  serialized page loads that no payload shape can shorten (the delay and Cloudflare politeness are the point). A batch or streaming endpoint would only save client round trips: 700 images at
  4 in flight is ~175 round trips, about 18 s at a 100 ms WAN RTT (estimate, not measured; these runs were on loopback). If the Duo shows RTT-bound image phases, raise core's image concurrency
  (`DEFAULT_ASSET_LIMITS.concurrency`, now 4; the hub gate is also 4) before adding an endpoint.
- **Too conservative on rate limits?** The hub's limiter was far too low for images (52 of 83 images dropped silently); fixed. The ZD page delay was 3x more cautious than needed on this
  IP; lowered with zero challenges in about 150 loads. Neoseeker and GameFAQs were not re-measured.
- **Shared server-side cache across devices** belongs to the hub work in #10; not built here. It would remove repeat downloads entirely, which beats any of the above for a second device.

## Not changed / follow-ups

- `fetchAssets` still drops a failed image silently (a `429` or `403` looks the same as a dead hotlink). Worth surfacing a count after the download.
- Plain-fetch image hosts (non-Cloudflare) were not touched; they were never serialized through Chromium.

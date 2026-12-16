# Cloudflare measurements (2026-10 to 2026-12)

Evidence behind the decisions in `docs/ARCHITECTURE.md` (Fetching, Hub). Re-run after any change of host, IP or provider.

## Browser vs plain client (home server, residential IP, 2026-10-01)

| Client | Result |
|---|---|
| `curl` / Node `fetch` | 403 always |
| Headless Chromium, default UA (`HeadlessChrome`) | stuck on "Just a moment" |
| Headless Chromium, normal mobile UA + `AutomationControlled` off | passes in ~3-6 s (all three sites) |
| `cf_clearance` cookie copied from a passing browser into `curl` (same UA) | still 403 (bound to the browser's TLS fingerprint) |

Other observations: ~30 requests in a few minutes got everything challenged; a direct hit on a guide page was challenged while the same page reached from the list passed;
the challenge redirect can drop the original query string; GameFAQs GET search returned the empty "popular games" page on cold sessions and was reliable with the homepage
warm-up (2026-10-19).

## Datacenter IP (RackNerd VPS, Debian 13, 2026-12-14)
Mobile Chrome UA, Chromium 159, headless, 8 s between requests, cold start.

| Request through `/proxy` | Result |
|---|---|
| GameFAQs search (`search_advanced`) | 200, 7.5-7.9 s (includes warm-up and challenge clearing) |
| GameFAQs FAQ list / TXT guide (497 KB) | 200, 3.2-3.4 s / 3.7-4.5 s |
| GameFAQs map image (`?raw=1`) | 200 `image/png`, 153 KB, 1.2-1.3 s |
| Neoseeker search (JSONP), FAQ list, guide, wiki index and page | 403, "Just a moment..." never cleared (42 s each: 20 s homepage wait + 20 s page wait) |
| Plain fetch of an allowlisted image host (`media.retroachievements.org`, `cdn.staticneo.com`) | 200 / 404 (real answer), ~0.2 s |

Neoseeker probed directly in the container for 60 s: first response `403` with `cf-mitigated: challenge`, title "Security check | Neoseeker" then "Just a moment...", a
`challenges.cloudflare.com` frame loads, page text says "If prompted, please complete the verification below". Nothing clears. A desktop Linux Chrome UA instead of the mobile
one, and loading images and fonts, made no difference. GameFAQs does not challenge that IP at all. Not tried, by design: challenge-solving services.

## Residential IP (home server, Ubuntu 24.04, Docker 29, 2026-12-14)
Same image, compose file and 8 s pacing, cold start, over the LAN to the key-protected port.

| Request through `/proxy` | VPS | Home |
|---|---|---|
| GameFAQs search / FAQ list / TXT guide (497 KB) | 200, 7.5 s / 3.3 s / 4 s | 200, 1.9 s / 0.6 s / 0.8 s |
| GameFAQs map image (`bytes=1`) | 200, 153 KB, 1.2 s | 200, 153 KB, 0.6 s |
| Neoseeker search (JSONP) | 403, never cleared (42 s) | 200, 20.5 s (challenge cleared) |
| Neoseeker FAQ list | 403 | 200, 21.1 s (waited again) |
| Neoseeker TXT guide / HTML guide (830 KB) | 403 | 200, 1.0 s / 1.9 s |
| Neoseeker wiki walkthrough index / page | 403 | 200, 1.1 s / 1.7 s |
| Neoseeker gallery image (`faqs.neoseeker.com/Games/DS/*.gif`, `bytes=1`) | not tested | 403 `Neoseeker - Error 403 : Access Denied` in 0.4 s |

- The first Neoseeker request of a cold Chromium waits out the Turnstile check (~20 s); the search and FAQ list both waited, later requests did not. Once cleared, 1-2 s per page.
- The gallery 403 is Neoseeker's own error page (no challenge) for the plain, non-Chromium fetch of `faqs.neoseeker.com`. Not investigated further (a workaround would spoof headers).
- Multi-page stress: 5 consecutive Castlevania Dawn of Sorrow wiki pages 8 s apart, all 200 in 1.0-2.8 s (95-102 KB), no challenge, no restart.
- Resources (768 MB cap, 1.5 CPU): idle before any browser fetch 85 MB; peak 713 MB (cold start through the first Neoseeker challenge); 430-520 MB and ~150 % CPU during the stress;
  after the 120 s idle close only `node` remains but the container still reports ~300-425 MB, about half file cache/tmpfs.
- Sandbox on, unauthenticated requests 401, loopback and off-list URLs 403.

## On-device WebView (Retroid Pocket Duo, Android 16, system WebView 133.0.6943.137, residential IP, 2026-12-14)
- GameFAQs search, FAQ list, TXT guide and map image: 0.6-2 s, no challenge shown. Neoseeker homepage cleared by itself in 8.7 s; its search, FAQ list and TXT guide then ran in 0.5-1 s each.
- Fingerprint (echo server on the LAN): UA `Mozilla/5.0 (Linux; Android 16; <device> Build/...) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.6943.137 Mobile Safari/537.36`
  (`; wv` and `Version/4.0` removed); no `X-Requested-With` (allow-list empty); no `sec-ch-ua` over plain http (https not checked).
- One mid-walkthrough request (a 9-page wiki walk) was challenged and not cleared in 15 s + 120 s unattended.
- Crash: the AOSP WebView (`com.android.webview`) aborts the whole app process with `FATAL partition_alloc_support.cc: Detected dangling raw_ptr in unretained` on `Chrome_IOThread`
  after 4 to 10 consecutive page loads in the hidden WebView (Neoseeker wiki walkthrough; reproduced 6 times, also with the main WebView idle, no DevTools, images blocked, cache
  disabled, or about:blank between loads). A single page load is fine.

## WebView crash investigation (2026-12-16)
- Abort: `[FATAL:partition_alloc_support.cc(770)] Detected dangling raw_ptr in unretained with id=0x...` on `Chrome_IOThread` (SIGTRAP), no usable stack (release build, task trace is one repeated address). A `base::Unretained` callback
  outlived its object in the network layer; the AOSP build makes the check fatal. Not caused by the app's JS bridge, DevTools, or the main WebView.
- Trigger (harness `tools/webview-harness`, local server, so no Cloudflare traffic): a main-frame load cancelled or replaced mid-flight. Interrupting `loadUrl` with images/XHR on the page, crashes took 3-45 s: every 200 ms
  single WebView 3 of 3 runs, fresh WebView per load 2 of 3; every ~500 ms `stopLoading()` first 3 of 3, `about:blank` first 3 of 3, plain 0 of 3 (survived 40 s each; so it is probabilistic and rate dependent). Waiting for
  `onPageFinished` between loads: 0 crashes in ~1,700 loads (pages that leave a slow XHR/image in flight at load included), and 30 consecutive Neoseeker wiki pages with every app-side option (bridge, polling, flush, Referer,
  outerHTML) without a crash.
- In the app: warm-up and re-navigation replace a loaded, ad-heavy page. Host switches (Neoseeker, GameFAQs, Zelda Dungeon alternating) crashed 2 of 3 runs within 4 requests; the first-ever cold challenge run crashed too.
- Fix: one WebView per host, `fetch()` inside it once warmed (same cookies, same TLS identity as navigation; falls back to navigation if Cloudflare answers with a challenge). Four 30-request runs alternating the three hosts: 0 crashes,
  Neoseeker 30 pages 0.2-0.5 s each (was 0.5-1 s), including one mid-run challenge that fell back and cleared in 10 s.
- Rejected: native HTTP (CapacitorHttp) with `cf_clearance` + WebView UA: Neoseeker 200, GameFAQs and Zelda Dungeon 403 "Just a moment".
- Not fixed: a challenge-driven navigation inside the page (Cloudflare's own reload) is outside the app's control; a separate `android:process` for the fetcher would contain that, at the cost of the interactive challenge overlay.
- Seen: after many loads in one process the WebView sometimes returns `chrome-error://chromewebdata/` (`ERR_NAME_NOT_RESOLVED`) while `ping` works; the plugin reports it as status 200. Restarting the process clears it.

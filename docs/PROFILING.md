# Profiling on a device

`packages/web/scripts/profile.mjs` measures the app's WebView on a real device over adb and the Chrome DevTools Protocol. Run it
from the repo root with the app in the foreground (not folded) and the device left alone:

```
ADB_SERIAL=<ip:port> npm run profile -- <command> [args]
```

`APP_ID` defaults to the debug build (`io.github.amn_96.wutdo.debug`). The script finds the app's pid, the display its activity is on
and that window's size, forwards a free local port, and removes it afterwards. Commands that scroll put the reader back where it was
and re-send a scroll event, so the saved reading position is the user's, not the test's.

| Command | What it answers |
|---|---|
| `idle [seconds]` | Does the app draw or burn CPU on its own? Frames and `top` for the app and WebView renderer processes. Should be ~0 frames. |
| `swipes [up\|down\|both] [n]` | Android frame stats (janky %, percentiles, slow draw / slow UI thread) for real touch flings in each direction. |
| `ab '<css>' ...` | Up flings with no override, then with each CSS override injected, from the same spot. Isolates which style costs frames. |
| `layers` | Composited layers grouped by size, plus GPU draw time and render passes per frame during up flings. |
| `trace [up\|down]` | Main-thread frame times; for each frame over 8 ms, what ran inside it (forced style recalc, scroll handlers with bundle location). |
| `restyle '<js>' ...` | Forced style + layout cost of a DOM change, six runs each. |

The screen runs at 120 Hz, so the frame budget is 8.3 ms. Android's "janky" count uses a looser deadline; read the percentiles too.
`swipes` goes through the normal touch-scroll path. Scripted `scrollBy` does not, and `Input.synthesizeScrollGesture` hangs in WebView.

## Method

Work from the symptom down, one layer at a time, and confirm each suspect with an A/B before changing code.

1. `idle`: rule out the app drawing on its own.
2. `swipes both`: is it direction-dependent? The reader bar shows on scroll up and hides on scroll down, so a difference between
   directions points at the bar or what it overlaps.
3. `trace`: is the main thread over budget? If not, the cost is in compositing or GPU draw, not JS or layout.
4. `layers`: count composited layers and GPU draw per frame. Compare against a guide that scrolls well.
5. `ab`: switch suspects off one at a time with CSS (`will-change`, `backdrop-filter`, `content-visibility`, `overflow`). Check the
   override does not change what is on screen: promoting an ancestor of `position: fixed` chrome makes the chrome scroll away, and the
   numbers then look great for the wrong reason.
6. `restyle`: price a specific DOM write, e.g. a custom property on `:root`.

## Findings so far (0.1.6, Retroid Pocket Duo)

- **Scrub bar ticks had `will-change: transform`.** One GPU layer per chapter (101 on a long GameFAQs guide, 111 layers total vs 28
  on a guide that scrolled well). The reader bar's `backdrop-filter` composited all of them every frame while it was showing, so
  scrolling up hitched: 7–9% janky, p50 14 ms. Without per-tick layers: 0.2%, p50 9 ms. Ticks only move on resize.
- **Burn-in drift set inherited custom properties on `:root`** once a minute, restyling the whole document: ~38 ms on a long text
  guide. Scoped to the drifting elements with a stylesheet rule: 0.7 ms.
- **Reader bar scroll handler** rewrote the percent text on every scroll event (each a relayout of the bar). Now once per frame and
  only when the value changes.
- Not the cause, measured: content size (171k px pages scroll fine), `content-visibility` chunks, the text reader's horizontal
  scroller, the iframe of the HTML reader, and overlay mode (pre-overlay build had the same numbers).

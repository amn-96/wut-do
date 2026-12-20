# Overlay mode plan

Fold the app to a small handle that floats over a running game, and open the reader as an overlay panel from it. Ported
from Game Twin's fold mode (GPL-3.0-or-later, see `docs/THIRD_PARTY_GAMETWIN.md`). Source read at
`alpha-minus/game-twin@0d44919`, `app/src/main/java/com/twinlore/app/ui/fold/`.

## Core idea: move the Capacitor WebView, don't copy it

Game Twin composes a second reader inside its panel and syncs reading position back through a store (`overlayReturns`).
We skip all of that. On fold, the Bridge WebView is detached from the activity's content view and added to the panel
window. On unfold it goes back. Same JS heap, same route, same scroll: no second WebView, no extra RAM, nothing to sync.

Capacitor's `Bridge.onPause/onStop` only notify plugins and never call `webView.onPause()`, so JS keeps running while
the activity is in the background.

Risks to prove on the Duo first (spike, step 1):
- **Density across displays.** The WebView was created with the activity's context, which is bound to the activity's
  display. Hosted in a window on the other screen (different density), Chromium might lay out at the wrong scale. If it
  does, the fallbacks are: limit the panel to the activity's display, or rebuild the WebView with the target display's
  context on swap (loses JS state; route and scroll would be restored from saved app state).
- **Activity death.** If Android destroys the backgrounded activity, `BridgeActivity.onDestroy` destroys the WebView,
  even while it is in the panel. The foreground service (below) makes this unlikely. Also check that `onDestroy` with
  the WebView reparented doesn't crash.
- **Focus.** The panel stays `FLAG_NOT_FOCUSABLE` so the game keeps its buttons. Text input (search) needs the window
  to become focusable temporarily (`FoldGuidePanelHost.setFocusable`). JS asks for this through the plugin when an input
  gets or loses focus.

## What we port

| Game Twin source | Our file (`packages/web/android/.../wutdo/overlay/`) | Change |
|---|---|---|
| `FoldController.kt` | `FoldController.java` | Keep the state machine and its invariants (handle up before the app goes back, the app returns on the built-in display, refold while overlay mode is on, forceUnfold). Drop `overlayReturns` (not needed with one shared WebView) and `OverlayMemory` persistence at first. |
| `FoldPlatform.kt` + `AndroidFoldPlatform.kt` (handle, display, and relaunch parts) | `FoldPlatform.java` | Keep: per-display window context, density-correct handle sizing, `moveTaskToBack`, `launchDisplayId` relaunch, `otherDisplayId`, `moveToDisplay` rollback, raising the handle above the panel. Drop: clock/battery readout, icon theming, pixel font, haptics, size and alpha sliders, wake receiver. |
| `FoldTabView.kt` | `HandleView.java` | Minimal: draggable circle with our icon. Tap opens/closes the panel, long-press returns to the app. |
| `guide/FoldGuidePanelHost.kt` | `PanelHost.java` | Keep the window params, park/unpark (`GONE` + `NOT_TOUCHABLE`), the memory-pressure and 10-minute release, and focus toggling. Replace `OverlayComposeRoot` with a plain `FrameLayout` that catches Back and holds the reparented WebView. When a parked panel is released, the WebView goes back to the activity instead of being destroyed. |
| `services/OverlayNetworkService.kt` | `OverlayService.java` | `specialUse` foreground service with a minimal notification, running while the panel window exists. |
| `FoldPermissionDialog.kt` | JS side | `Settings.canDrawOverlays` check; `ACTION_MANAGE_OVERLAY_PERMISSION` intent. The dialog itself is our web UI (terse copy). |

Not ported: the Compose reader UI, achievements, settings, image viewer, and the detected-game banner (everything else
under `guide/`).

## JS surface

A Capacitor plugin, `Overlay`: `canDrawOverlays()`, `requestPermission()`, `fold()`, `swapAppDisplay()`, `setFocusable(bool)`,
plus events `folded`, `panelShown`, `panelParked`, `unfolded`. The web UI adds a fold button to the reader bar. Long-press
swaps the app to the other screen, and a panel-mode bar has App / Swap / Fold. Layout must hold at both screens' CSS sizes.

## Manifest

`SYSTEM_ALERT_WINDOW`, `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_SPECIAL_USE`, `POST_NOTIFICATIONS`. Service with
`foregroundServiceType="specialUse"` and a `PROPERTY_SPECIAL_USE_FGS_SUBTYPE` property.

## Steps

1. **Spike:** fold, handle, and reparent the WebView into a panel on one display, then swap the panel to the second
   screen. Check density, input, and JS liveness on the Duo. Decide fallbacks.
2. Port the controller and platform with the ordering and rollback rules. Unit-test the controller against a fake
   platform, mirroring the relevant cases in `FoldControllerTest.kt`.
3. Park/unpark, memory release, foreground service.
4. JS plugin and UI: fold button, permission flow, panel bar, focus for inputs.
5. On-device pass: fold over a running game on each screen, swap, Back, search input, 10-minute release, and process
   kill recovery.

Every ported file keeps Game Twin's copyright line, gets a modification notice, and is listed in
`docs/THIRD_PARTY_GAMETWIN.md`.

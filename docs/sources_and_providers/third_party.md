# Third-party code and data

| What | Terms | Where |
|---|---|---|
| Game Twin (overlay mode) | GPL-3.0-or-later | below |
| PokéAPI data and sprites | BSD-3; sprites © Nintendo, Creatures, GAME FREAK | [pokedex.md](pokedex.md#attribution) |
| Bulbapedia text | CC BY-NC-SA 2.5 | [bulbapedia.md](bulbapedia.md) |
| Qualcomm QNN runtime | Qualcomm notice | `licenses/qualcomm-qnn-notice.txt` |

## Notices

- **Bulbapedia walkthroughs**, fetched on request and not part of the app: text by [Bulbapedia](https://bulbapedia.bulbagarden.net/wiki/Bulbapedia:Copyrights) editors, [CC BY-NC-SA 2.5](https://creativecommons.org/licenses/by-nc-sa/2.5/).
- **Qualcomm AI Engine Direct (QNN) runtime**, for NPU acceleration on Android: © Qualcomm Technologies, Inc., proprietary, redistributed in object code under the Qualcomm AI Stack License, which is `LICENSE.pdf` inside [the package](https://repo1.maven.org/maven2/com/qualcomm/qti/qnn-runtime/2.53.0/) ([notices](../../licenses/qualcomm-qnn-notice.txt)). The APK carries its Hexagon libraries (Skels); the app downloads the rest on request from Qualcomm's Maven Central release. It is not covered by WutDo's AGPL license.
- **LiteRT and LiteRT-LM** (Google), Apache 2.0; their native libraries are downloaded on request.
- **[PokéAPI](https://github.com/PokeAPI/pokeapi)** data for the Pokédex, under its [BSD 3-Clause license](../../packages/web/src/pokeapi-license.txt). Sprites are from [PokeAPI/sprites](https://github.com/PokeAPI/sprites); the images are © Nintendo, Creatures Inc. and GAME FREAK Inc. Pokémon and Pokémon character names are trademarks of Nintendo.
- **EmbeddingGemma 2** (Google), Apache 2.0, downloaded on request and not part of the APK.
- **Box art:** from the [libretro-thumbnails](https://github.com/libretro-thumbnails/libretro-thumbnails) project and its contributors. The art itself belongs to each game's developers and publishers.

## Game Twin code used in WutDo

WutDo's overlay mode is adapted from **Game Twin** by Mert Aslantürk.

- Source: https://github.com/alpha-minus/game-twin, commit `0d449198b13ffb33905643ded06e9577cd3b4b98`
- License: GNU GPL v3.0 or later. WutDo is AGPL-3.0-only; section 13 of each license permits combining them. Adapted
  files keep the GPL-3.0-or-later terms and the original copyright notice.
- The Game Twin name, logo and artwork are excluded from its license and are not used here.

Each adapted file starts with:

```
Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
Modified for WutDo, <YYYY-MM-DD>: <summary>
```

### Files

| WutDo file | Adapted from | What changed |
|---|---|---|
| `overlay/FoldController.java` | `FoldController.kt` | Java port of the state machine and its invariants. Dropped `overlayReturns`, handle look, `enterOverlay`, `closeApp`, `unfoldToOtherScreen`, persistence; a listener replaces the StateFlows; closing the panel is unconditional so a parked panel returns the shared WebView. |
| `overlay/FoldPlatform.java` | `FoldPlatform.kt` | Same seam with plain-int display ids and a boolean `bringAppToFront`; handle look and `closeApp` removed. |
| `overlay/AndroidFoldPlatform.java` | `AndroidFoldPlatform.kt` | Kept per-display window context, density-sized handle, `moveTaskToBack`, `launchDisplayId` relaunch, `otherDisplayId`, `moveToDisplay` rollback, handle raise. Dropped clock/battery, icon theming, pixel font, haptics, size/alpha settings, wake receiver, persistence. Panel hosts the reparented WebView. |
| `overlay/HandleView.java` | `FoldTabView.kt` | Reduced to a draggable circle with a code-drawn glyph; tap, hold, drag. |
| `overlay/PanelHost.java` | `guide/FoldGuidePanelHost.kt` | Kept window params, park/unpark, memory and 10-minute release, focus toggling and keyboard-on-focus. Compose root replaced by a FrameLayout holding the Capacitor WebView, which returns to the activity on release. |
| `overlay/OverlayService.java` | `services/OverlayNetworkService.kt` | Java port; same foreground-in-`onCreate` and `specialUse` type. |
| `overlay/FoldControllerTest.java` (test) | `FoldControllerTest.kt` | Scenarios re-written against the trimmed controller and a recording fake platform. |

`overlay/OverlayPlugin.java`, `overlay/HandleMenu.java`, `src/overlay.ts`, `src/back.ts` and `src/OverlayUi.tsx` are WutDo's own.

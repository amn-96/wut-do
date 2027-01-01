# Overlay mode

The app folds to a small handle floating over a running game and opens the reader as a panel. Adapted from Game Twin ([attribution](../sources_and_providers/third_party.md)).

- The Capacitor WebView is moved into the panel window and back, never duplicated, so route, scroll and JS state carry over.
- The panel is not focusable, so the game keeps its buttons; it becomes focusable only while a text input has focus.
- A foreground service runs while the panel exists, because losing the activity would destroy the WebView.
- A panel window needs `FLAG_HARDWARE_ACCELERATED`, or the WebView renders in software and drops frames.
- With a guide open the handle shows the game's cover with a WutDo badge; otherwise the accent disc. The web layer pushes the cover, theme colours and reduce-motion setting (`setLook`).
- The panel opens and closes as a circle from the handle (380 / 300 ms), and the hold menu stretches out of the handle's disc. The handle is re-added after either window so it stays on top.

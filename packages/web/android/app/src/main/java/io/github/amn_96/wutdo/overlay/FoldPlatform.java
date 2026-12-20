// Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
// Modified for WutDo, 2026-12-20: Java port; display ids are plain ints (NO_DISPLAY when absent), no handle look, no close-app hook.
package io.github.amn_96.wutdo.overlay;

/**
 * Every side effect folding needs. {@link FoldController} holds the rules, this holds the Android, so the ordering guarantees (handle up
 * before the app goes down) can be unit tests.
 */
interface FoldPlatform {

    int NO_DISPLAY = -1;

    /** The built-in display, the only one no other app can cover with a presentation window; {@link #NO_DISPLAY} if it cannot be resolved. */
    int mainDisplayId();

    boolean canDrawOverlays();

    /** True only when the handle is genuinely on screen: if not, the caller must not background the app, with nothing left to bring it back. */
    boolean showHandle(int displayId, float xFraction, float yFraction);

    void hideHandle();

    /** True only when the app really went to the back; a false would leave it foregrounded with the handle up and nothing to ever take it down. */
    boolean moveAppToBack();

    /**
     * Asks the app back to {@code displayId}. Returns whether it was already resumed at that moment: no onResume follows then, so the caller
     * must settle the fold itself.
     */
    boolean bringAppToFront(int displayId);

    /** The lowest valid display other than {@code currentDisplayId}, or {@link #NO_DISPLAY}. */
    int otherDisplayId(int currentDisplayId);

    /** Puts the panel up on the handle's display. False when the window was refused. */
    boolean showPanel();

    /** Takes the panel down for good, handing the WebView back to the activity. Safe when there is none. */
    void hidePanel();

    /** Hides the panel but keeps it (and the WebView in it) so the next {@link #showPanel} is instant. */
    void parkPanel();

    /** Moves the handle and any open panel to {@code displayId}. False means nothing moved. */
    boolean moveToDisplay(int displayId);
}

// Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
// Modified for WutDo, 2026-12-20: Java port of the fold state machine; dropped overlayReturns, handle look, enterOverlay, closeApp and persistence; listener replaces StateFlows.
package io.github.amn_96.wutdo.overlay;

/**
 * The overlay state machine.
 *
 * The app is never backgrounded without a visible handle: the handle goes up first and comes down last, and a missing overlay permission
 * refuses the fold outright. The app always returns on the built-in display and only the overlay ever moves, since no activity can be
 * raised above another app's presentation window, while overlay windows sit above those.
 */
public final class FoldController {

    public enum FoldResult { FOLDED, ALREADY_FOLDED, PERMISSION_MISSING, HANDLE_FAILED }

    public interface Listener {
        void onFoldChanged(boolean folded);
        void onPanelChanged(boolean open);
    }

    private static final int DEFAULT_DISPLAY = 0;

    private final FoldPlatform platform;
    private Listener listener = new Listener() {
        @Override public void onFoldChanged(boolean folded) {}
        @Override public void onPanelChanged(boolean open) {}
    };
    private boolean folded;
    private boolean panelOpen;
    /** Entered and not yet left by one of overlay's own ways back into the app; while on, a resume nobody asked for refolds. */
    private boolean overlayMode;
    private int foldedDisplayId = DEFAULT_DISPLAY;

    FoldController(FoldPlatform platform) {
        this.platform = platform;
    }

    void setListener(Listener listener) {
        this.listener = listener;
    }

    public boolean isFolded() {
        return folded;
    }

    public boolean isPanelOpen() {
        return panelOpen;
    }

    private void setFolded(boolean value) {
        if (folded == value) return;
        folded = value;
        listener.onFoldChanged(value);
    }

    private void setPanelOpen(boolean value) {
        if (panelOpen == value) return;
        panelOpen = value;
        listener.onPanelChanged(value);
    }

    /** Folds to a handle on {@code displayId}; the panel is one tap on the handle further. */
    public FoldResult fold(int displayId, float xFraction, float yFraction) {
        if (folded) return FoldResult.ALREADY_FOLDED;
        if (!platform.canDrawOverlays()) return FoldResult.PERMISSION_MISSING;
        if (!platform.showHandle(displayId, xFraction, yFraction)) return FoldResult.HANDLE_FAILED;
        foldedDisplayId = displayId;
        if (!platform.moveAppToBack()) {
            platform.hideHandle();
            return FoldResult.HANDLE_FAILED;
        }
        setFolded(true);
        overlayMode = true;
        return FoldResult.FOLDED;
    }

    /**
     * Brings the app back on the built-in display, leaving overlay mode before asking so the resume that follows reads as a return. The
     * handle stays up until {@link #onActivityResumed}, so a relaunch that does not land strands nothing.
     */
    public void unfold() {
        if (!folded) return;
        overlayMode = false;
        int main = platform.mainDisplayId();
        if (main != FoldPlatform.NO_DISPLAY) foldedDisplayId = main;
        closePanel();
        returnAppToFront();
    }

    /** A tap on the handle may do something other than what was asked, but never nothing: no panel to open means the app comes back. */
    public void onHandleTapped() {
        if (!folded) return;
        if (panelOpen) {
            parkPanel();
            return;
        }
        if (!openPanel()) unfold();
    }

    public boolean openPanel() {
        if (!folded) return false;
        if (panelOpen) return true;
        if (!platform.showPanel()) return false;
        setPanelOpen(true);
        return true;
    }

    /** Moves the handle and open panel to the other display, leaving the app alone. False with nowhere to go or when the move did not take. */
    public boolean swapGuidePanelDisplay() {
        if (!folded) return false;
        int target = platform.otherDisplayId(foldedDisplayId);
        if (target == FoldPlatform.NO_DISPLAY || !platform.moveToDisplay(target)) return false;
        foldedDisplayId = target;
        return true;
    }

    /** Hides the panel but keeps it warm, leaving the handle over the game. */
    public void parkPanel() {
        if (!panelOpen) return;
        setPanelOpen(false);
        platform.parkPanel();
    }

    /** Takes the panel down for good, parked or not: the shared WebView lives in it and must be handed back. */
    private void closePanel() {
        setPanelOpen(false);
        platform.hidePanel();
    }

    /** Relaunches the app on the other display. Refused while folded, where the overlay lives on a display of its own. */
    public boolean swapAppDisplay(int fromDisplayId) {
        if (folded) return false;
        int target = platform.otherDisplayId(fromDisplayId);
        if (target == FoldPlatform.NO_DISPLAY) return false;
        platform.bringAppToFront(target);
        return true;
    }

    public boolean canSwapFrom(int displayId) {
        return platform.otherDisplayId(displayId) != FoldPlatform.NO_DISPLAY;
    }

    /**
     * An app that was in front all along gets no resume to settle the fold, so the handle comes down here; otherwise the handle waits for
     * {@link #onActivityResumed}.
     */
    private void returnAppToFront() {
        if (!platform.bringAppToFront(foldedDisplayId)) return;
        setFolded(false);
        platform.hideHandle();
    }

    /**
     * The activity is on screen again by whatever route. A resume is proof the app is back and the handle goes at once, unless overlay mode
     * is still on: then nobody asked for this return and the app goes straight back behind the handle (see {@link #refold}). True means it
     * refolded, so the app's own on-foreground work should stand down.
     */
    public boolean onActivityResumed() {
        if (!folded) return false;
        if (overlayMode && refold()) return true;
        overlayMode = false;
        setFolded(false);
        closePanel();
        platform.hideHandle();
        return false;
    }

    private boolean refold() {
        openPanel();
        return platform.moveAppToBack();
    }

    /** Gets the app back when the handle is not what is being pressed; also sweeps a stray handle when nothing is folded. */
    public void forceUnfold() {
        if (folded) {
            overlayMode = false;
            closePanel();
            returnAppToFront();
            return;
        }
        closePanel();
        platform.hideHandle();
    }
}

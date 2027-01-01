// Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
// Modified for WutDo, 2026-12-20: Java port of the handle, display and relaunch parts; panel is the reparented WebView in PanelHost; no clock, icon theming, haptics, size or alpha settings.
package io.github.amn_96.wutdo.overlay;

import android.app.Activity;
import android.app.ActivityOptions;
import android.content.Context;
import android.content.Intent;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.hardware.display.DisplayManager;
import android.provider.Settings;
import android.util.Log;
import android.view.Display;
import android.view.Gravity;
import android.view.WindowManager;
import android.webkit.WebView;
import io.github.amn_96.wutdo.MainActivity;

/** The Android half of folding: puts windows on a particular display, takes them down, and moves the task. Decisions live in {@link FoldController}. */
final class AndroidFoldPlatform implements FoldPlatform {

    private static final String TAG = "OverlayFold";

    private final Context context;
    private final PanelHost panelHost = new PanelHost();
    private FoldController controller;
    private Activity activity;
    private WebView webView;
    private Runnable onBack = () -> {};
    private OverlayLook look = new OverlayLook(null, 0, 0, 0xFF202124, 0xFFFFFFFF, true);
    private boolean activityResumed;

    private HandleView handleView;
    private HandleMenu handleMenu;
    private WindowManager handleWindowManager;
    private WindowManager.LayoutParams handleParams;
    private int handleDisplayId;
    /** Where the handle sits as fractions of the display; kept in memory so the next fold starts where it was dragged to. */
    private float handleX = 1f;
    private float handleY = 0.5f;
    private int handleSizePx;
    private int displayWidth;
    private int displayHeight;

    AndroidFoldPlatform(Context applicationContext) {
        context = applicationContext;
    }

    void bind(FoldController controller, Runnable onBack) {
        this.controller = controller;
        this.onBack = onBack;
    }

    /** The plugin loads again whenever the activity is recreated, which may be on the other display. */
    void attach(Activity activity, WebView webView) {
        this.activity = activity;
        this.webView = webView;
    }

    void setLook(OverlayLook next) {
        look = next;
        panelHost.setMotion(next.motion);
        if (handleView != null) handleView.setLook(next);
    }

    void setResumed(boolean resumed) {
        activityResumed = resumed;
    }

    int activityDisplayId() {
        return activity.getWindowManager().getDefaultDisplay().getDisplayId();
    }

    /** The display the handle is on while folded, else the one the app is on. */
    int currentDisplayId() {
        return handleView != null ? handleDisplayId : activityDisplayId();
    }

    float handleX() {
        return handleX;
    }

    float handleY() {
        return handleY;
    }

    void setPanelFocusable(boolean focusable) {
        panelHost.setFocusable(focusable);
    }

    @Override
    public boolean canDrawOverlays() {
        return Settings.canDrawOverlays(context);
    }

    @Override
    public boolean showHandle(int displayId, float xFraction, float yFraction) {
        if (handleView != null) hideHandle();
        // No fallback to another display: a handle on a screen the controller does not think it folded from is worse than none.
        Display display = context.getSystemService(DisplayManager.class).getDisplay(displayId);
        if (display == null) return false;
        handleDisplayId = displayId;
        handleX = xFraction;
        handleY = yFraction;

        // Without a window context bound to the target display the window lands on the default display whichever screen the app was on.
        Context windowContext = context.createDisplayContext(display).createWindowContext(WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY, null);
        WindowManager windowManager = windowContext.getSystemService(WindowManager.class);
        displayWidth = windowManager.getCurrentWindowMetrics().getBounds().width();
        displayHeight = windowManager.getCurrentWindowMetrics().getBounds().height();
        // The two screens differ in density, so the size comes from this display's metrics and not the app's.
        handleSizePx = Math.round(HandleView.WINDOW_DP * windowContext.getResources().getDisplayMetrics().density);

        WindowManager.LayoutParams layout = new WindowManager.LayoutParams(
            handleSizePx,
            handleSizePx,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            // Not focusable, or the game underneath loses its input. NO_LIMITS lets the handle sit flush against a cutout edge.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
            PixelFormat.TRANSLUCENT);
        layout.gravity = Gravity.TOP | Gravity.LEFT;
        layout.x = Math.round(handleX * (displayWidth - handleSizePx));
        layout.y = Math.round(handleY * (displayHeight - handleSizePx));
        layout.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;

        // Only singletons are captured: the handle outlives the activity by design.
        HandleView view = new HandleView(windowContext, () -> { dismissHandleMenu(); controller.onHandleTapped(); }, this::showHandleMenu, this::dragHandleTo);
        view.setLook(look);
        try {
            windowManager.addView(view, layout);
        } catch (WindowManager.BadTokenException | WindowManager.InvalidDisplayException refused) {
            Log.e(TAG, "Overlay window refused; is the permission still granted?", refused);
            return false;
        }
        handleView = view;
        handleWindowManager = windowManager;
        handleParams = layout;
        return true;
    }

    private void showHandleMenu() {
        dismissHandleMenu();
        float density = handleView.getResources().getDisplayMetrics().density;
        boolean hasOther = otherDisplayId(handleDisplayId) != NO_DISPLAY;
        int disc = Math.round(HandleView.DISC_DP * density);
        int inset = (handleSizePx - disc) / 2;
        // Opens toward the middle of the screen, and kept above the bottom edge.
        boolean onRight = handleParams.x + handleSizePx / 2 > displayWidth / 2;
        int edge = onRight ? displayWidth - handleParams.x - inset - disc : handleParams.x + inset;
        int discTop = handleParams.y + inset;
        int y = Math.max(0, Math.min(discTop, displayHeight - HandleMenu.height(hasOther ? 3 : 2, density)));
        Runnable swap = () -> controller.swapGuidePanelDisplay();
        Runnable full = () -> controller.unfold();
        Runnable close = this::closeApp;
        Object[] entries = hasOther ? new Object[] {"Swap screen", swap, "Full app", full, "Close", close} : new Object[] {"Full app", full, "Close", close};
        handleMenu = new HandleMenu(handleView.getContext(), look, edge, y, onRight, discTop - y, entries);
        raiseHandle();
    }

    private void dismissHandleMenu() {
        if (handleMenu == null) return;
        handleMenu.dismiss();
        handleMenu = null;
    }

    /** Windows first, so the handle does not linger through the teardown; then the task, so the launcher does not reopen it mid-exit. */
    private void closeApp() {
        hideHandle();
        if (activity != null) activity.finishAffinity();
        System.exit(0);
    }

    private void dragHandleTo(float rawX, float rawY, boolean finished) {
        dismissHandleMenu();
        int maxX = displayWidth - handleSizePx;
        int maxY = displayHeight - handleSizePx;
        handleParams.x = Math.max(0, Math.min(maxX, Math.round(rawX - handleSizePx / 2f)));
        handleParams.y = Math.max(0, Math.min(maxY, Math.round(rawY - handleSizePx / 2f)));
        handleWindowManager.updateViewLayout(handleView, handleParams);
        if (finished) {
            handleX = handleParams.x / (float) maxX;
            handleY = handleParams.y / (float) maxY;
        }
    }

    @Override
    public void hideHandle() {
        // The panel goes first and unconditionally: a full-screen reader over a game with no handle left to close it is the state this exists to prevent.
        hidePanel();
        dismissHandleMenu();
        if (handleView == null) return;
        handleWindowManager.removeView(handleView);
        handleView = null;
        handleWindowManager = null;
        handleParams = null;
    }

    @Override
    public boolean moveAppToBack() {
        return activity != null && activity.moveTaskToBack(true);
    }

    @Override
    public boolean bringAppToFront(int displayId) {
        boolean wasAlreadyInFront = activityResumed;
        Intent intent = new Intent(context, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        ActivityOptions options = ActivityOptions.makeBasic();
        options.setLaunchDisplayId(displayId);
        try {
            context.startActivity(intent, options.toBundle());
        } catch (RuntimeException refused) {
            // The handle stays up and is the way to try again.
            Log.e(TAG, "Could not bring the app back to display " + displayId, refused);
        }
        return wasAlreadyInFront;
    }

    @Override
    public int otherDisplayId(int currentDisplayId) {
        int other = NO_DISPLAY;
        for (Display display : context.getSystemService(DisplayManager.class).getDisplays()) {
            if (display.isValid() && display.getDisplayId() != currentDisplayId && (other == NO_DISPLAY || display.getDisplayId() < other)) {
                other = display.getDisplayId();
            }
        }
        return other;
    }

    @Override
    public boolean showPanel() {
        // The handle's own window context, so the panel lands on the handle's display. No handle, no panel.
        if (handleView == null || webView == null) return false;
        Context windowContext = handleView.getContext();
        Point origin = handleCentre();
        if (!panelHost.unpark(windowContext, origin) && !panelHost.show(windowContext, webView, onBack, origin)) return false;
        raiseHandle();
        return true;
    }

    /** Where the panel's reveal starts and ends, in screen pixels. */
    private Point handleCentre() {
        int[] corner = {handleParams.x, handleParams.y};
        // A handle added this frame has no position of its own yet.
        if (handleView.isLaidOut()) handleView.getLocationOnScreen(corner);
        return new Point(corner[0] + handleSizePx / 2, corner[1] + handleSizePx / 2);
    }

    /** All are overlay windows, so z-order is insertion order: the handle goes back on top by being added again. */
    private void raiseHandle() {
        handleWindowManager.removeViewImmediate(handleView);
        handleWindowManager.addView(handleView, handleParams);
    }

    @Override
    public void hidePanel() {
        panelHost.hide();
    }

    @Override
    public void parkPanel() {
        panelHost.park(handleCentre());
    }

    /**
     * Between the teardown and the rebuild there is no handle, and on a second screen the handle is the only way back. A move that fails
     * puts everything back where it was, and a restore that also fails hands the app to the controller to force forward.
     */
    @Override
    public boolean moveToDisplay(int displayId) {
        boolean panelWasOpen = panelHost.isShowing();
        int previousDisplay = handleDisplayId;
        hideHandle();
        if (showHandle(displayId, handleX, handleY)) {
            if (panelWasOpen) showPanel();
            return true;
        }
        Log.w(TAG, "Could not move the handle to display " + displayId + "; restoring " + previousDisplay);
        if (!showHandle(previousDisplay, handleX, handleY)) {
            controller.forceUnfold();
        } else if (panelWasOpen) {
            showPanel();
        }
        return false;
    }
}

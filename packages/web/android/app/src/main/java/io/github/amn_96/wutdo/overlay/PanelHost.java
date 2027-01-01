// Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
// Modified for WutDo, 2026-12-20: Compose root replaced by a FrameLayout that hosts the reparented Capacitor WebView; release returns the WebView to the activity.
package io.github.amn_96.wutdo.overlay;

import android.animation.Animator;
import android.animation.AnimatorListenerAdapter;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.PixelFormat;
import android.graphics.Point;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewAnimationUtils;
import android.view.ViewGroup;
import android.view.ViewTreeObserver;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.WebView;
import android.widget.FrameLayout;

/**
 * Owns the panel's overlay window. The panel is the app's own WebView lifted out of the activity, so reading position and JS state carry
 * over; it is parked rather than destroyed so reopening is instant, and handed back to the activity when released.
 */
final class PanelHost {

    private static final long PARK_TIMEOUT_MS = 10L * 60 * 1000;
    private static final long REVEAL_MS = 380;
    private static final long CONCEAL_MS = 300;

    /** Back only reaches a focusable window, so this sees it while a text field has focus. */
    private static final class BackAwareLayout extends FrameLayout {
        private final Runnable onBack;

        BackAwareLayout(Context context, Runnable onBack) {
            super(context);
            this.onBack = onBack;
        }

        @Override
        public boolean dispatchKeyEvent(KeyEvent event) {
            if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event);
            if (event.getAction() == KeyEvent.ACTION_UP) onBack.run();
            return true;
        }
    }

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable releaseParked = this::hide;
    private final ComponentCallbacks2 memoryCallbacks = new ComponentCallbacks2() {
        @Override
        public void onTrimMemory(int level) {
            // UI_HIDDEN is left out: it arrives as the app goes behind the game, which is every fold.
            boolean releases = level == TRIM_MEMORY_RUNNING_LOW || level == TRIM_MEMORY_RUNNING_CRITICAL || level >= TRIM_MEMORY_BACKGROUND;
            if (releases && parked) mainHandler.post(PanelHost.this::hide);
        }

        @Override
        public void onLowMemory() {
            if (parked) mainHandler.post(PanelHost.this::hide);
        }

        @Override
        public void onConfigurationChanged(Configuration newConfig) {}
    };

    private BackAwareLayout root;
    private WindowManager windowManager;
    private WindowManager.LayoutParams params;
    private WebView webView;
    private ViewGroup webViewParent;
    private int webViewIndex;
    private ViewGroup.LayoutParams webViewParams;
    private Context appContext;
    private int parkedDisplayId;
    private boolean parked;
    private ViewTreeObserver.OnWindowFocusChangeListener pendingKeyboard;
    private Animator circle;
    private boolean motion = true;

    void setMotion(boolean on) {
        motion = on;
    }

    boolean isShowing() {
        return root != null && !parked;
    }

    /** False means the window was refused and the WebView is back in the activity. */
    boolean show(Context windowContext, WebView panelWebView, Runnable onBack, Point origin) {
        if (root != null) hide();
        windowManager = windowContext.getSystemService(WindowManager.class);
        params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            // Not focusable, so the game keeps its buttons; see setFocusable. No watch-outside-touch: a tap on the game is the game's.
            // A window added outside an activity is not hardware accelerated unless asked, and the WebView then renders in software.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            // Translucent, so the game shows around the reveal circle.
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.LEFT;

        webView = panelWebView;
        webViewParent = (ViewGroup) webView.getParent();
        webViewIndex = webViewParent.indexOfChild(webView);
        webViewParams = webView.getLayoutParams();
        webViewParent.removeView(webView);
        root = new BackAwareLayout(windowContext, onBack);
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        try {
            windowManager.addView(root, params);
        } catch (WindowManager.BadTokenException | WindowManager.InvalidDisplayException refused) {
            returnWebView(root);
            root = null;
            return false;
        }
        appContext = windowContext.getApplicationContext();
        // A visible overlay window is what lets the service go foreground from behind the game.
        OverlayService.start(appContext);
        revealFrom(origin);
        return true;
    }

    /** Widens a circle from {@code origin} once the panel has laid out, which is when it knows where it is on screen. */
    private void revealFrom(Point origin) {
        if (!motion) return;
        BackAwareLayout shown = root;
        shown.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override
            public boolean onPreDraw() {
                shown.getViewTreeObserver().removeOnPreDrawListener(this);
                // A park or release may have overtaken the first frame.
                if (root == shown && !parked) animateCircle(origin, true, null);
                return true;
            }
        });
    }

    private void animateCircle(Point origin, boolean opening, Runnable then) {
        int[] corner = new int[2];
        root.getLocationOnScreen(corner);
        int x = origin.x - corner[0];
        int y = origin.y - corner[1];
        float small = HandleView.DISC_DP / 2f * root.getResources().getDisplayMetrics().density;
        float full = (float) Math.hypot(Math.max(x, root.getWidth() - x), Math.max(y, root.getHeight() - y));
        stopCircle();
        circle = ViewAnimationUtils.createCircularReveal(root, x, y, opening ? small : full, opening ? full : small);
        circle.setDuration(opening ? REVEAL_MS : CONCEAL_MS);
        circle.setInterpolator(OverlayLook.EASE);
        if (then != null) {
            circle.addListener(new AnimatorListenerAdapter() {
                @Override
                public void onAnimationEnd(Animator animation) {
                    then.run();
                }
            });
        }
        circle.start();
    }

    private void stopCircle() {
        if (circle == null) return;
        circle.removeAllListeners();
        circle.cancel();
        circle = null;
    }

    /**
     * A search field cannot take a character in a window that refuses focus, and a game cannot take a button in one that has it, so the
     * window is focusable only while a field in the panel is.
     */
    void setFocusable(boolean focusable) {
        if (parked || root == null) return;
        if (!focusable) cancelPendingKeyboard();
        int flags = focusable ? params.flags & ~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE : params.flags | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        if (flags != params.flags) {
            params.flags = flags;
            windowManager.updateViewLayout(root, params);
        }
        if (focusable) showKeyboardOnWindowFocus();
    }

    /** The tap that focused the field asked for the keyboard before the window could hold focus, and nothing asks again. */
    private void showKeyboardOnWindowFocus() {
        cancelPendingKeyboard();
        if (root.hasWindowFocus()) {
            showKeyboard();
            return;
        }
        pendingKeyboard = hasFocus -> {
            if (!hasFocus) return;
            cancelPendingKeyboard();
            root.post(this::showKeyboard);
        };
        root.getViewTreeObserver().addOnWindowFocusChangeListener(pendingKeyboard);
    }

    private void cancelPendingKeyboard() {
        if (pendingKeyboard == null) return;
        root.getViewTreeObserver().removeOnWindowFocusChangeListener(pendingKeyboard);
        pendingKeyboard = null;
    }

    private void showKeyboard() {
        View focused = root.findFocus();
        if (focused == null) return;
        root.getContext().getSystemService(InputMethodManager.class).showSoftInput(focused, 0);
    }

    /** Hidden and untouchable, but the WebView stays in its window. Released after {@link #PARK_TIMEOUT_MS} or under memory pressure. */
    void park(Point origin) {
        if (root == null || parked) return;
        cancelPendingKeyboard();
        params.flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        windowManager.updateViewLayout(root, params);
        BackAwareLayout gone = root;
        if (motion && gone.isAttachedToWindow() && gone.getWidth() > 0) animateCircle(origin, false, () -> gone.setVisibility(View.GONE));
        else gone.setVisibility(View.GONE);
        parked = true;
        parkedDisplayId = root.getDisplay().getDisplayId();
        appContext.registerComponentCallbacks(memoryCallbacks);
        mainHandler.postDelayed(releaseParked, PARK_TIMEOUT_MS);
    }

    /** Shows a parked panel on {@code windowContext}'s display; one parked elsewhere is released and false tells the caller to build anew. */
    boolean unpark(Context windowContext, Point origin) {
        if (!parked) return false;
        if (windowContext.getDisplay().getDisplayId() != parkedDisplayId) {
            hide();
            return false;
        }
        params.flags = (params.flags & ~WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE) | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        stopCircle();
        root.setVisibility(View.VISIBLE);
        windowManager.updateViewLayout(root, params);
        clearParking();
        revealFrom(origin);
        return true;
    }

    private void clearParking() {
        mainHandler.removeCallbacks(releaseParked);
        if (parked) appContext.unregisterComponentCallbacks(memoryCallbacks);
        parked = false;
    }

    private void returnWebView(BackAwareLayout from) {
        from.removeView(webView);
        webViewParent.addView(webView, webViewIndex, webViewParams);
    }

    /** Takes the window down, parked or not, and gives the WebView back to the activity. Safe when there is none. */
    void hide() {
        if (root == null) return;
        clearParking();
        cancelPendingKeyboard();
        stopCircle();
        BackAwareLayout gone = root;
        root = null;
        windowManager.removeView(gone);
        returnWebView(gone);
        OverlayService.stop(appContext);
    }
}

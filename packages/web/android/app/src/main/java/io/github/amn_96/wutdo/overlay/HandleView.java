// Copyright (c) 2026 Mert Aslantürk (Game Twin, GPL-3.0-or-later)
// Modified for WutDo, 2026-12-20: reduced from FoldTabView to a plain draggable circle with a code-drawn glyph; no readout, haptics, rings or recess.
package io.github.amn_96.wutdo.overlay;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.os.Build;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;

/** The folded app's mark over a game: tap toggles the panel, hold opens its menu, drag moves it. */
final class HandleView extends View {

    interface Drag {
        void to(float rawX, float rawY, boolean finished);
    }

    private static final int FALLBACK_ACCENT = 0xFF6750A4;
    // OLED burn-in: the handle sits over a game for hours, so it fades once left alone and its disc wanders inside the window.
    private static final long FADE_AFTER_MS = 10_000;
    private static final float FADED_ALPHA = 0.35f;
    private static final long DRIFT_EVERY_MS = 60_000;
    private static final int[][] ORBIT = {{0, 0}, {3, 2}, {-2, 3}, {-3, -2}, {2, -3}};
    private static final int DRIFT_DP = 3;

    private final Paint disc = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glyph = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int slop;
    private final Runnable onTap;
    private final Runnable onHold;
    private final Drag onDrag;
    private final Runnable holdTimer = this::hold;
    private final Runnable fade = () -> animate().alpha(FADED_ALPHA).setDuration(1500);
    private final Runnable drift = this::drift;
    private int orbitStep;
    private float downX;
    private float downY;
    private boolean dragging;
    private boolean held;

    HandleView(Context windowContext, Runnable onTap, Runnable onHold, Drag onDrag) {
        super(windowContext);
        this.onTap = onTap;
        this.onHold = onHold;
        this.onDrag = onDrag;
        slop = ViewConfiguration.get(windowContext).getScaledTouchSlop();
        disc.setColor(Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? windowContext.getColor(android.R.color.system_accent1_500) : FALLBACK_ACCENT);
        disc.setAlpha(230);
        glyph.setColor(0xFFFFFFFF);
    }

    private void drift() {
        orbitStep = (orbitStep + 1) % ORBIT.length;
        invalidate();
        postDelayed(drift, DRIFT_EVERY_MS);
    }

    private void wake() {
        removeCallbacks(fade);
        animate().cancel();
        setAlpha(1f);
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        wake();
        postDelayed(fade, FADE_AFTER_MS);
        postDelayed(drift, DRIFT_EVERY_MS);
    }

    @Override
    protected void onDetachedFromWindow() {
        removeCallbacks(fade);
        removeCallbacks(drift);
        super.onDetachedFromWindow();
    }

    private void hold() {
        held = true;
        onHold.run();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float density = getResources().getDisplayMetrics().density;
        // The disc is inset by the drift distance, so no position in the orbit clips it.
        float size = getWidth() - 2 * DRIFT_DP * density;
        canvas.translate((DRIFT_DP + ORBIT[orbitStep][0]) * density, (DRIFT_DP + ORBIT[orbitStep][1]) * density);
        canvas.drawCircle(size / 2, size / 2, size / 2, disc);
        // The logo's three bars on its 24-unit grid, centred in the disc.
        float unit = size / 36f;
        float inset = (size - 24 * unit) / 2;
        canvas.drawRect(inset + 11 * unit, inset + 3 * unit, inset + 13 * unit, inset + 22 * unit, glyph);
        canvas.drawRect(inset + 3 * unit, inset + 6 * unit, inset + 11 * unit, inset + 10 * unit, glyph);
        canvas.drawRect(inset + 13 * unit, inset + 13 * unit, inset + 21 * unit, inset + 17 * unit, glyph);
    }

    @Override
    public boolean onTouchEvent(MotionEvent event) {
        switch (event.getActionMasked()) {
            case MotionEvent.ACTION_DOWN:
                wake();
                downX = event.getRawX();
                downY = event.getRawY();
                dragging = false;
                held = false;
                postDelayed(holdTimer, ViewConfiguration.getLongPressTimeout());
                return true;
            case MotionEvent.ACTION_MOVE:
                if (held) return true;
                if (!dragging && Math.hypot(event.getRawX() - downX, event.getRawY() - downY) > slop) {
                    dragging = true;
                    removeCallbacks(holdTimer);
                }
                if (dragging) onDrag.to(event.getRawX(), event.getRawY(), false);
                return true;
            case MotionEvent.ACTION_UP:
                removeCallbacks(holdTimer);
                postDelayed(fade, FADE_AFTER_MS);
                if (dragging) onDrag.to(event.getRawX(), event.getRawY(), true);
                else if (!held) onTap.run();
                return true;
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(holdTimer);
                postDelayed(fade, FADE_AFTER_MS);
                return true;
            default:
                return super.onTouchEvent(event);
        }
    }
}

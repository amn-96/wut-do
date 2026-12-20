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

/** The folded app's mark over a game: tap toggles the panel, hold returns to the app, drag moves it. */
final class HandleView extends View {

    interface Drag {
        void to(float rawX, float rawY, boolean finished);
    }

    private static final int FALLBACK_ACCENT = 0xFF6750A4;

    private final Paint disc = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Paint glyph = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final int slop;
    private final Runnable onTap;
    private final Runnable onHold;
    private final Drag onDrag;
    private final Runnable holdTimer = this::hold;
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

    private void hold() {
        held = true;
        onHold.run();
    }

    @Override
    protected void onDraw(Canvas canvas) {
        float size = getWidth();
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
                if (dragging) onDrag.to(event.getRawX(), event.getRawY(), true);
                else if (!held) onTap.run();
                return true;
            case MotionEvent.ACTION_CANCEL:
                removeCallbacks(holdTimer);
                return true;
            default:
                return super.onTouchEvent(event);
        }
    }
}

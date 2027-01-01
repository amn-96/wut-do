package io.github.amn_96.wutdo.overlay;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Outline;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewOutlineProvider;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The handle's long-press menu: it stretches out of the handle's circle, and goes on a pick or on any touch outside it. */
final class HandleMenu {

    private static final int ROW_DP = 44;
    private static final int PAD_DP = 4;
    private static final int GAP_DP = 8;
    private static final long OPEN_MS = 300;

    private final WindowManager windowManager;
    private final FrameLayout frame;
    private final LinearLayout list;
    private final boolean motion;
    private boolean dismissed;

    static int height(int rows, float density) {
        return Math.round((rows * ROW_DP + 2 * PAD_DP) * density);
    }

    /**
     * The window runs from the menu to the far side of the handle's disc, so the menu has room to start on it; the caller puts the
     * handle back on top. {@code edge} is the disc's outer side measured from the screen edge the menu hangs on, {@code discY} the
     * disc's top below the menu's. {@code entries} alternates labels and their actions.
     */
    HandleMenu(Context windowContext, OverlayLook look, int edge, int y, boolean alignRight, int discY, Object... entries) {
        windowManager = windowContext.getSystemService(WindowManager.class);
        motion = look.motion;
        float density = windowContext.getResources().getDisplayMetrics().density;
        frame = new FrameLayout(windowContext) {
            @Override
            public boolean onTouchEvent(MotionEvent event) {
                int action = event.getActionMasked();
                if (action == MotionEvent.ACTION_OUTSIDE || action == MotionEvent.ACTION_DOWN) dismiss();
                return true;
            }
        };
        list = new LinearLayout(windowContext);
        list.setClickable(true);
        list.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable background = new GradientDrawable();
        background.setColor(look.surface);
        background.setAlpha(0xF5);
        background.setCornerRadius(20 * density);
        list.setBackground(background);
        int pad = Math.round(PAD_DP * density);
        list.setPadding(0, pad, 0, pad);
        for (int i = 0; i < entries.length; i += 2) {
            Runnable action = (Runnable) entries[i + 1];
            TextView row = new TextView(windowContext);
            row.setText((String) entries[i]);
            row.setTextColor(look.onSurface);
            row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            row.setMinHeight(Math.round(ROW_DP * density));
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(Math.round(18 * density), 0, Math.round(22 * density), 0);
            row.setOnClickListener((v) -> {
                dismiss();
                action.run();
            });
            list.addView(row, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }
        int unspecified = View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED);
        list.measure(unspecified, unspecified);
        int width = list.getMeasuredWidth();
        int disc = Math.round(HandleView.DISC_DP * density);
        int reach = Math.round(GAP_DP * density) + disc;
        frame.addView(list, new FrameLayout.LayoutParams(width, FrameLayout.LayoutParams.WRAP_CONTENT, alignRight ? Gravity.LEFT : Gravity.RIGHT));
        if (motion) unfurl(width, list.getMeasuredHeight(), disc, discY, alignRight ? reach : -reach, density);

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            width + reach,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            // Outside touches still reach the game; the menu only hears about them so it can close.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH
                | WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | (alignRight ? Gravity.RIGHT : Gravity.LEFT);
        params.x = edge;
        params.y = y;
        params.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS;
        windowManager.addView(frame, params);
    }

    /** Starts as a disc lying on the handle, {@code shift} pixels from where the menu ends up, and stretches to the menu's shape. */
    private void unfurl(int width, int height, int disc, int discY, int shift, float density) {
        int discX = shift > 0 ? width - disc : 0;
        ValueAnimator stretch = ValueAnimator.ofFloat(0f, 1f).setDuration(OPEN_MS);
        stretch.setInterpolator(OverlayLook.EASE);
        list.setOutlineProvider(new ViewOutlineProvider() {
            @Override
            public void getOutline(View view, Outline outline) {
                float t = (float) stretch.getAnimatedValue();
                outline.setRoundRect(mix(discX, 0, t), mix(discY, 0, t), mix(discX + disc, width, t), mix(discY + disc, height, t),
                    mix(disc / 2f, 20 * density, t));
            }
        });
        list.setClipToOutline(true);
        list.setTranslationX(shift);
        stretch.addUpdateListener((running) -> {
            list.setTranslationX(shift * (1 - (float) running.getAnimatedValue()));
            list.invalidateOutline();
        });
        stretch.start();
        for (int i = 0; i < list.getChildCount(); i++) {
            View row = list.getChildAt(i);
            row.setAlpha(0f);
            row.animate().alpha(1f).setStartDelay(120 + 35L * i).setDuration(150);
        }
    }

    private static int mix(float from, float to, float t) {
        return Math.round(from + (to - from) * t);
    }

    void dismiss() {
        if (dismissed) return;
        dismissed = true;
        if (motion) list.animate().alpha(0f).setDuration(120).withEndAction(() -> windowManager.removeView(frame));
        else windowManager.removeView(frame);
    }
}

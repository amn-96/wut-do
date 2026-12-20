package io.github.amn_96.wutdo.overlay;

import android.content.Context;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

/** The handle's long-press menu: a small window beside it, gone on a pick or on any touch outside it. */
final class HandleMenu {

    private final WindowManager windowManager;
    private final LinearLayout list;

    /** {@code entries} alternates labels and their actions. */
    HandleMenu(Context windowContext, int x, int y, boolean alignRight, Object... entries) {
        windowManager = windowContext.getSystemService(WindowManager.class);
        float density = windowContext.getResources().getDisplayMetrics().density;
        list = new LinearLayout(windowContext) {
            @Override
            public boolean onTouchEvent(MotionEvent event) {
                if (event.getActionMasked() == MotionEvent.ACTION_OUTSIDE) dismiss();
                return true;
            }
        };
        list.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable background = new GradientDrawable();
        background.setColor(0xF0202124);
        background.setCornerRadius(12 * density);
        list.setBackground(background);
        int pad = Math.round(4 * density);
        list.setPadding(0, pad, 0, pad);
        for (int i = 0; i < entries.length; i += 2) {
            Runnable action = (Runnable) entries[i + 1];
            TextView row = new TextView(windowContext);
            row.setText((String) entries[i]);
            row.setTextColor(0xFFFFFFFF);
            row.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
            row.setMinHeight(Math.round(44 * density));
            row.setGravity(Gravity.CENTER_VERTICAL);
            row.setPadding(Math.round(16 * density), 0, Math.round(20 * density), 0);
            row.setOnClickListener((v) -> {
                dismiss();
                action.run();
            });
            list.addView(row);
        }

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            // Outside touches still reach the game; the menu only hears about them so it can close.
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH,
            PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | (alignRight ? Gravity.RIGHT : Gravity.LEFT);
        params.x = x;
        params.y = y;
        windowManager.addView(list, params);
    }

    void dismiss() {
        if (list.isAttachedToWindow()) windowManager.removeView(list);
    }
}

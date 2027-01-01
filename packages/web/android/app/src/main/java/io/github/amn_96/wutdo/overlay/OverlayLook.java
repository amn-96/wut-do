package io.github.amn_96.wutdo.overlay;

import android.graphics.Bitmap;
import android.view.animation.Interpolator;
import android.view.animation.PathInterpolator;

/** What the web layer says the overlay should look like: the open guide's cover (null with no guide open) and the theme's colours. */
final class OverlayLook {

    /** The web app's --ease-standard. */
    static final Interpolator EASE = new PathInterpolator(0.2f, 0f, 0f, 1f);

    final Bitmap art;
    final int primary;
    final int onPrimary;
    final int surface;
    final int onSurface;
    final boolean motion;

    OverlayLook(Bitmap art, int primary, int onPrimary, int surface, int onSurface, boolean motion) {
        this.art = art;
        this.primary = primary;
        this.onPrimary = onPrimary;
        this.surface = surface;
        this.onSurface = onSurface;
        this.motion = motion;
    }
}

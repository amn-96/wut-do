package io.github.amn_96.gameguideduo;

import android.view.Window;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Brightness of the display this Activity's window is on, via the window's screenBrightness attribute. Unlike the system setting it
 * touches no other display (the second screen of a dual-screen handheld) and stops applying when the app is not in front.
 */
@CapacitorPlugin(name = "ScreenBrightness")
public class ScreenBrightnessPlugin extends Plugin {

    private float wanted = WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE;

    @PluginMethod
    public void set(PluginCall call) {
        wanted = call.getFloat("value", WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
        apply(wanted);
        call.resolve();
    }

    @Override
    protected void handleOnPause() {
        apply(WindowManager.LayoutParams.BRIGHTNESS_OVERRIDE_NONE);
    }

    @Override
    protected void handleOnResume() {
        apply(wanted);
    }

    private void apply(float brightness) {
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            WindowManager.LayoutParams params = window.getAttributes();
            params.screenBrightness = brightness;
            window.setAttributes(params);
        });
    }
}

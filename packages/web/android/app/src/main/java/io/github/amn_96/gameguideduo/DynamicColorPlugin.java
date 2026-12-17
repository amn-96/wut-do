package io.github.amn_96.gameguideduo;

import android.os.Build;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The system accent color Android 12+ derives from the wallpaper (Material You), as the seed for the app's own M3 palette. */
@CapacitorPlugin(name = "DynamicColor")
public class DynamicColorPlugin extends Plugin {

    @PluginMethod
    public void accent(PluginCall call) {
        JSObject ret = new JSObject();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            int argb = getContext().getColor(android.R.color.system_accent1_500);
            ret.put("color", String.format("#%06x", argb & 0xFFFFFF));
        } else {
            ret.put("color", null);
        }
        call.resolve(ret);
    }
}

package io.github.amn_96.wutdo.overlay;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Fold mode: the app shrinks to a handle over another app, and the reader opens from it as an overlay panel hosting this same WebView.
 * The controller and platform are process-wide, since the handle outlives the activity that created it.
 */
@CapacitorPlugin(name = "Overlay")
public class OverlayPlugin extends Plugin {

    private static AndroidFoldPlatform platform;
    private static FoldController controller;

    @Override
    public void load() {
        if (platform == null) {
            platform = new AndroidFoldPlatform(getContext().getApplicationContext());
            controller = new FoldController(platform);
        }
        platform.attach(getActivity(), getBridge().getWebView());
        platform.bind(controller, () -> notifyListeners("back", new JSObject()));
        controller.setListener(new FoldController.Listener() {
            @Override
            public void onFoldChanged(boolean folded) {
                notifyListeners(folded ? "folded" : "unfolded", new JSObject());
            }

            @Override
            public void onPanelChanged(boolean open) {
                notifyListeners(open ? "panelShown" : "panelParked", new JSObject());
            }
        });
    }

    public static void onActivityResumed() {
        platform.setResumed(true);
        controller.onActivityResumed();
    }

    public static void onActivityPaused() {
        platform.setResumed(false);
    }

    @PluginMethod
    public void canDrawOverlays(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("value", platform.canDrawOverlays());
        call.resolve(ret);
    }

    /** Opens the overlay permission screen for this app; once that is granted, asks for notifications, which only the foreground service's notice needs. */
    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (!platform.canDrawOverlays()) {
            Intent settings = new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(settings);
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            getActivity().requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
        }
        call.resolve();
    }

    @PluginMethod
    public void setLook(PluginCall call) {
        String encoded = call.getString("art");
        Bitmap art = null;
        if (encoded != null) {
            byte[] bytes = Base64.decode(encoded, Base64.DEFAULT);
            art = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        }
        OverlayLook look = new OverlayLook(art, color(call, "primary"), color(call, "onPrimary"), color(call, "surface"), color(call, "onSurface"),
            Boolean.TRUE.equals(call.getBoolean("motion")));
        getActivity().runOnUiThread(() -> {
            platform.setLook(look);
            call.resolve();
        });
    }

    private static int color(PluginCall call, String name) {
        return Color.parseColor(call.getString(name));
    }

    @PluginMethod
    public void fold(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            FoldController.FoldResult outcome = controller.fold(platform.activityDisplayId(), platform.handleX(), platform.handleY());
            JSObject ret = new JSObject();
            ret.put("result", outcome.name());
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void unfold(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            controller.unfold();
            call.resolve();
        });
    }

    @PluginMethod
    public void swapAppDisplay(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject ret = new JSObject();
            ret.put("value", controller.swapAppDisplay(platform.activityDisplayId()));
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void swapPanelDisplay(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            JSObject ret = new JSObject();
            ret.put("value", controller.swapGuidePanelDisplay());
            call.resolve(ret);
        });
    }

    @PluginMethod
    public void parkPanel(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            controller.parkPanel();
            call.resolve();
        });
    }

    @PluginMethod
    public void setFocusable(PluginCall call) {
        boolean focusable = Boolean.TRUE.equals(call.getBoolean("value"));
        getActivity().runOnUiThread(() -> {
            platform.setPanelFocusable(focusable);
            call.resolve();
        });
    }

    @PluginMethod
    public void hasOtherDisplay(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("value", controller.canSwapFrom(platform.currentDisplayId()));
        call.resolve(ret);
    }
}

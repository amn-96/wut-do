package io.github.amn_96.wutdo;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "DownloadNotice")
public class DownloadNoticePlugin extends Plugin {

    private boolean asked;

    @PluginMethod
    public void show(PluginCall call) {
        // Without the permission the downloads still run in the background, unannounced.
        if (!asked && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            asked = true;
            getActivity().requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0);
        }
        double total = call.getData().optDouble("total", 0);
        int percent = total > 0 ? (int) (call.getData().optDouble("done", 0) * 100 / total) : -1;
        getActivity().runOnUiThread(() -> {
            DownloadService.show(getContext(), call.getString("title"), call.getString("text"), percent);
            call.resolve();
        });
    }

    @PluginMethod
    public void finish(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            DownloadService.finish(getContext(), call.getString("title"), call.getString("text"));
            call.resolve();
        });
    }
}

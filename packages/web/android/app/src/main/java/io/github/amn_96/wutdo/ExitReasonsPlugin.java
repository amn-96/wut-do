package io.github.amn_96.wutdo;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.os.Build;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.util.List;

/**
 * How this app's earlier processes died. A native crash (e.g. a WebView SIGTRAP) takes the JS log with it and apps cannot read logcat,
 * so the next launch asks the system, which keeps the last few exits (API 30+).
 */
@CapacitorPlugin(name = "ExitReasons")
public class ExitReasonsPlugin extends Plugin {

    private static final int MAX_TRACE_CHARS = 2000;

    @PluginMethod
    public void since(PluginCall call) {
        JSArray exits = new JSArray();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            long after = call.getLong("timestamp", 0L);
            ActivityManager manager = (ActivityManager) getContext().getSystemService(Context.ACTIVITY_SERVICE);
            List<ApplicationExitInfo> infos = manager.getHistoricalProcessExitReasons(getContext().getPackageName(), 0, 10);
            for (ApplicationExitInfo info : infos) {
                int reason = info.getReason();
                boolean crashed = reason == ApplicationExitInfo.REASON_CRASH || reason == ApplicationExitInfo.REASON_CRASH_NATIVE || reason == ApplicationExitInfo.REASON_ANR;
                if (!crashed || info.getTimestamp() <= after) continue;
                JSObject exit = new JSObject();
                exit.put("timestamp", info.getTimestamp());
                exit.put("process", info.getProcessName());
                exit.put("reason", reasonName(reason));
                exit.put("description", info.getDescription());
                exit.put("trace", trace(info));
                exits.put(exit);
            }
        }
        JSObject out = new JSObject();
        out.put("exits", exits);
        call.resolve(out);
    }

    private static String reasonName(int reason) {
        if (reason == ApplicationExitInfo.REASON_CRASH_NATIVE) return "CRASH_NATIVE";
        if (reason == ApplicationExitInfo.REASON_ANR) return "ANR";
        return "CRASH";
    }

    /** Native tombstones are protobuf from Android 12 on, so keep only the printable runs (thread names, libraries, symbols). */
    private static String trace(ApplicationExitInfo info) {
        try (InputStream stream = info.getTraceInputStream()) {
            if (stream == null) return "";
            StringBuilder text = new StringBuilder();
            StringBuilder run = new StringBuilder();
            int next;
            while ((next = stream.read()) != -1 && text.length() < MAX_TRACE_CHARS) {
                if (next >= 32 && next < 127) {
                    run.append((char) next);
                    continue;
                }
                if (run.length() >= 6) text.append(run).append('\n');
                run.setLength(0);
            }
            return text.length() > MAX_TRACE_CHARS ? text.substring(0, MAX_TRACE_CHARS) : text.toString();
        } catch (Exception e) {
            return "trace unreadable: " + e;
        }
    }
}

package io.github.amn_96.gameguideduo;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Shows or hides the WebView's own vertical scrollbar, so the reader's scrub bar can take its place. */
@CapacitorPlugin(name = "Scrollbar")
public class ScrollbarPlugin extends Plugin {

    @PluginMethod
    public void set(PluginCall call) {
        boolean visible = call.getBoolean("visible", true);
        getActivity().runOnUiThread(() -> getBridge().getWebView().setVerticalScrollBarEnabled(visible));
        call.resolve();
    }
}

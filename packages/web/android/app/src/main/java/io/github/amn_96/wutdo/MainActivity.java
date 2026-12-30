package io.github.amn_96.wutdo;

import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import io.github.amn_96.wutdo.overlay.OverlayPlugin;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(ScreenBrightnessPlugin.class);
        registerPlugin(WebViewFetchPlugin.class);
        registerPlugin(DynamicColorPlugin.class);
        registerPlugin(ScrollbarPlugin.class);
        registerPlugin(ExitReasonsPlugin.class);
        registerPlugin(OverlayPlugin.class);
        registerPlugin(LocalAiPlugin.class);
        registerPlugin(DownloadNoticePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // Its stretch effect takes the app's fixed bars with it; stretch.ts redoes it on the content alone.
        getBridge().getWebView().setOverScrollMode(View.OVER_SCROLL_NEVER);
    }

    @Override
    public void onResume() {
        super.onResume();
        OverlayPlugin.onActivityResumed();
    }

    @Override
    public void onPause() {
        OverlayPlugin.onActivityPaused();
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (!hasFocus) return;
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        controller.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        controller.hide(WindowInsetsCompat.Type.systemBars());
    }
}

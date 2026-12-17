package io.github.amn_96.gameguideduo;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Driver for core's BrowserFetcher (packages/core/src/browser.ts): one hidden WebView per host behind the app's own WebView (alpha 0),
 * a Chromium that clears Cloudflare where OkHttp gets 403. All fetching rules live in the fetcher; this only loads, evaluates and
 * shows the challenge overlay. WebView methods run on the UI thread; calls are answered from WebViewClient and JavascriptInterface callbacks.
 */
@CapacitorPlugin(name = "WebViewFetch")
public class WebViewFetchPlugin extends Plugin {

    private final Map<String, WebView> webs = new HashMap<>();
    private final Map<String, FrameLayout> overlays = new HashMap<>();
    private final Map<String, Integer> statuses = new ConcurrentHashMap<>();
    private final Map<String, PluginCall> navigations = new ConcurrentHashMap<>();
    private final Map<String, PluginCall> prompts = new ConcurrentHashMap<>();
    private final Map<Integer, PluginCall> evaluations = new ConcurrentHashMap<>();
    private final AtomicInteger evaluationIds = new AtomicInteger();

    @PluginMethod
    public void open(PluginCall call) {
        String host = call.getString("host");
        getActivity().runOnUiThread(() -> {
            if (!webs.containsKey(host)) createWebView(host);
            call.resolve();
        });
    }

    @PluginMethod
    public void navigate(PluginCall call) {
        String host = call.getString("host");
        Map<String, String> headers = new HashMap<>();
        if (call.getString("referer") != null) headers.put("Referer", call.getString("referer"));
        navigations.put(host, call);
        getActivity().runOnUiThread(() -> webs.get(host).loadUrl(call.getString("url"), headers));
    }

    @PluginMethod
    public void evaluate(PluginCall call) {
        int id = evaluationIds.incrementAndGet();
        evaluations.put(id, call);
        String script = "(async()=>(" + call.getString("script") + "))().then(function(v){FetchBridge.done(" + id
            + ",JSON.stringify(v===undefined?null:v))},function(){FetchBridge.done(" + id + ",'null')})";
        getActivity().runOnUiThread(() -> webs.get(call.getString("host")).evaluateJavascript(script, null));
    }

    @JavascriptInterface
    public void done(int id, String json) {
        evaluations.remove(id).resolve(new JSObject().put("json", json));
    }

    @PluginMethod
    public void showPrompt(PluginCall call) {
        String host = call.getString("host");
        prompts.put(host, call);
        getActivity().runOnUiThread(() -> {
            FrameLayout overlay = overlays.get(host);
            overlay.getChildAt(1).setVisibility(View.VISIBLE);
            overlay.setAlpha(1f);
            overlay.bringToFront();
        });
    }

    @PluginMethod
    public void hidePrompt(PluginCall call) {
        String host = call.getString("host");
        answerPrompt(host, false);
        getActivity().runOnUiThread(() -> {
            FrameLayout overlay = overlays.get(host);
            overlay.getChildAt(1).setVisibility(View.GONE);
            overlay.setAlpha(0f);
            ViewGroup parent = (ViewGroup) overlay.getParent();
            parent.removeView(overlay);
            parent.addView(overlay, 0);
            call.resolve();
        });
    }

    private void answerPrompt(String host, boolean cancelled) {
        PluginCall pending = prompts.remove(host);
        if (pending != null) pending.resolve(new JSObject().put("cancelled", cancelled));
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void createWebView(String host) {
        WebView web = new WebView(getActivity());
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUserAgentString(settings.getUserAgentString().replace("; wv", "").replace(" Version/4.0", ""));
        if (WebViewFeature.isFeatureSupported(WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) {
            WebSettingsCompat.setRequestedWithHeaderOriginAllowList(settings, Collections.<String>emptySet());
        }
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.addJavascriptInterface(this, "FetchBridge");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                statuses.put(host, 200);
            }

            /**
             * Only the site and Cloudflare's challenge host load. Ad frames refresh themselves, cancelling loads in flight, which trips
             * the WebView 133 dangling-pointer abort during a long download even when the fetcher never navigates.
             */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String requested = request.getUrl().getHost();
                if (host.equals(requested) || "challenges.cloudflare.com".equals(requested)) return null;
                return new WebResourceResponse("text/plain", "utf-8", 204, "Blocked", null, null);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                PluginCall pending = request.isForMainFrame() ? navigations.remove(host) : null;
                if (pending != null) pending.reject(error.getDescription() + " (" + error.getErrorCode() + ")");
            }

            @Override
            public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) statuses.put(host, response.getStatusCode());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                CookieManager.getInstance().flush();
                PluginCall pending = navigations.remove(host);
                if (pending != null) pending.resolve(new JSObject().put("status", statuses.get(host)));
            }
        });
        webs.put(host, web);
        overlays.put(host, buildOverlay(host, web));
    }

    private FrameLayout buildOverlay(String host, WebView web) {
        Button cancel = new Button(getActivity());
        cancel.setText("Cancel");
        cancel.setOnClickListener((view) -> answerPrompt(host, true));
        TextView message = new TextView(getActivity());
        message.setText("Complete the check to continue");
        message.setTextColor(Color.WHITE);
        message.setPadding(24, 0, 24, 0);
        LinearLayout bar = new LinearLayout(getActivity());
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.BLACK);
        bar.addView(message, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        bar.addView(cancel);
        bar.setVisibility(View.GONE);
        FrameLayout overlay = new FrameLayout(getActivity());
        overlay.addView(web, new FrameLayout.LayoutParams(-1, -1));
        overlay.addView(bar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        overlay.setAlpha(0f);
        ((ViewGroup) getActivity().findViewById(android.R.id.content)).addView(overlay, 0, new ViewGroup.LayoutParams(-1, -1));
        return overlay;
    }
}

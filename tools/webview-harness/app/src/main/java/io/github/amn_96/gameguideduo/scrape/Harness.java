package io.github.amn_96.gameguideduo.scrape;

import android.app.Activity;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;

public class Harness extends Activity {
    static final String TAG = "HARN";
    final Handler ui = new Handler(Looper.getMainLooper());
    FrameLayout root;
    WebView web;
    String mode, base;
    int total, done;
    long t0;
    boolean eval, attach, js, ua, full, poll, bridge, flush, reqwith, referer, mainwv;
    String last, variant;
    boolean interrupt;
    String prefix;
    long gap;
    final java.util.ArrayDeque<String> queue = new java.util.ArrayDeque<>();
    final java.util.HashSet<String> seen = new java.util.HashSet<>();

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        setContentView(root);
        mode = getIntent().getStringExtra("mode");
        base = getIntent().getStringExtra("base");
        total = getIntent().getIntExtra("n", 30);
        eval = getIntent().getBooleanExtra("eval", true);
        attach = getIntent().getBooleanExtra("attach", true);
        js = getIntent().getBooleanExtra("js", true);
        ua = getIntent().getBooleanExtra("ua", true);
        full = getIntent().getBooleanExtra("full", false);
        poll = getIntent().getBooleanExtra("poll", false);
        bridge = getIntent().getBooleanExtra("bridge", false);
        flush = getIntent().getBooleanExtra("flush", false);
        reqwith = getIntent().getBooleanExtra("reqwith", false);
        referer = getIntent().getBooleanExtra("referer", false);
        mainwv = getIntent().getBooleanExtra("mainwv", false);
        interrupt = getIntent().getBooleanExtra("interrupt", false);
        variant = getIntent().getStringExtra("variant");
        prefix = getIntent().getStringExtra("prefix");
        gap = getIntent().getIntExtra("gap", 300);
        Log.e(TAG, "start mode=" + mode + " base=" + base + " n=" + total + " eval=" + eval + " attach=" + attach + " js=" + js + " webview=" + WebView.getCurrentWebViewPackage().versionName);
        if (mainwv) { WebView main = new WebView(this); main.loadUrl("about:blank"); root.addView(main, new ViewGroup.LayoutParams(-1, -1)); }
        ui.postDelayed(this::next, 500);
    }

    WebView make() {
        WebView view = new WebView(this);
        view.getSettings().setJavaScriptEnabled(js);
        view.getSettings().setDomStorageEnabled(true);
        if (ua) view.getSettings().setUserAgentString(view.getSettings().getUserAgentString().replace("; wv", "").replace(" Version/4.0", ""));
        view.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView v, String url) {
                if (interrupt) return;
                if (flush) android.webkit.CookieManager.getInstance().flush();
                if (eval) v.evaluateJavascript(full ? "document.documentElement.outerHTML" : "document.documentElement.outerHTML.length", len -> finished(url, full ? String.valueOf(len.length()) : len));
                else finished(url, "-");
            }
        });
        if (bridge) view.addJavascriptInterface(new Object() { @android.webkit.JavascriptInterface public void done(int c) {} }, "FetchBridge");
        if (reqwith && androidx.webkit.WebViewFeature.isFeatureSupported(androidx.webkit.WebViewFeature.REQUESTED_WITH_HEADER_ALLOW_LIST)) androidx.webkit.WebSettingsCompat.setRequestedWithHeaderOriginAllowList(view.getSettings(), java.util.Collections.<String>emptySet());
        android.webkit.CookieManager.getInstance().setAcceptCookie(true);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(view, true);
        if (attach) {
            view.setAlpha(0f);
            root.addView(view, new ViewGroup.LayoutParams(-1, -1));
        }
        return view;
    }

    void finished(String url, String len) {
        done++;
        Log.e(TAG, "loaded " + done + "/" + total + " " + url + " len=" + len + " t=" + (System.currentTimeMillis() - t0) + "ms");
        if (done >= total) { Log.e(TAG, "DONE all " + total); return; }
        if (prefix != null && web != null) {
            web.evaluateJavascript("JSON.stringify([...document.querySelectorAll('a[href]')].map(a=>a.href.split('#')[0]).filter(h=>h.startsWith('" + prefix + "')))", links -> {
                try {
                    org.json.JSONArray arr = new org.json.JSONArray(new org.json.JSONTokener(links).nextValue().toString());
                    for (int k = 0; k < arr.length(); k++) if (seen.add(arr.optString(k))) queue.add(arr.optString(k));
                } catch (Exception e) { Log.e(TAG, "links " + e); }
                ui.postDelayed(this::next, gap);
            });
            return;
        }
        ui.postDelayed(this::next, gap);
    }

    void next() {
        if (t0 == 0) t0 = System.currentTimeMillis();
        String url = prefix == null ? base.replace("{i}", String.valueOf(done)) : (done == 0 ? base : queue.poll());
        if (url == null) { Log.e(TAG, "DONE queue empty after " + done); return; }
        seen.add(url);
        if ("fresh".equals(mode)) {
            if (web != null) { root.removeView(web); web.destroy(); }
            web = make();
        } else if (web == null) {
            web = make();
        }
        if ("stop".equals(variant)) web.stopLoading();
        if ("blank".equals(variant)) { web.loadUrl("about:blank"); try { Thread.sleep(0); } catch (Exception e) {} ui.postDelayed(() -> web.loadUrl(url), 400); last = url; if (interrupt) { done++; Log.e(TAG, "nav " + done); if (done >= total) { Log.e(TAG, "DONE all " + total); return; } ui.postDelayed(this::next, 50 + (long) (Math.random() * gap)); } return; }
        if (referer && last != null) web.loadUrl(url, java.util.Collections.singletonMap("Referer", last)); else web.loadUrl(url);
        last = url;
        if (interrupt) { done++; Log.e(TAG, "nav " + done); if (done >= total) { Log.e(TAG, "DONE all " + total); return; } ui.postDelayed(this::next, 50 + (long) (Math.random() * gap)); }
        if (poll) pollLoop(web, System.currentTimeMillis());
    }

    void pollLoop(WebView view, long begin) {
        ui.postDelayed(() -> {
            if (view != web || System.currentTimeMillis() - begin > 20000) return;
            view.evaluateJavascript("document.readyState+document.title", v -> {});
            pollLoop(view, begin);
        }, 500);
    }
}

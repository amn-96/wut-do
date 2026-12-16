package io.github.amn_96.guideshelf;

import android.annotation.SuppressLint;
import android.graphics.Color;
import android.net.Uri;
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
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONTokener;

/**
 * Fetches Cloudflare-protected pages with a real WebView (same Chromium engine and TLS fingerprint as Chrome), which clears the
 * managed challenge where curl/OkHttp get 403. Mirrors server/src/browser.ts: one request at a time, host homepage warmed once per
 * session, Referer chained from the last good page, challenge titles waited out, query re-requested if the challenge drops it.
 * One WebView per host, each staying on its site and fetching further pages with in-page fetch() (navigating away from a loaded,
 * ad-heavy page can abort the system WebView); the WebViews live behind the app's own WebView (alpha 0). A challenge that does not
 * clear by itself brings that WebView to the front with
 * a Cancel button so the user can tick the checkbox. Cookies are the app-wide CookieManager jar, so clearance survives restarts.
 */
@CapacitorPlugin(name = "WebViewFetch")
public class WebViewFetchPlugin extends Plugin {

    private static final Pattern CHALLENGE = Pattern.compile("Just a moment|Attention Required|Security check", Pattern.CASE_INSENSITIVE);
    private static final Pattern TITLE = Pattern.compile("<title[^>]*>([^<]*)", Pattern.CASE_INSENSITIVE);
    private static final long AUTO_CLEAR_MS = 15_000, USER_CLEAR_MS = 120_000, PAGE_LOAD_MS = 45_000, HOST_GAP_MS = 800;

    private final ExecutorService queue = Executors.newSingleThreadExecutor();
    private final Set<String> warmed = new HashSet<>();
    private final Map<String, String> lastOkUrl = new HashMap<>();
    private final Map<String, Long> lastEnd = new HashMap<>();
    private volatile CompletableFuture<String[]> pendingBytes;
    private volatile boolean started, cancelled;
    private volatile int status = 200;
    private volatile String loadError;
    private final Map<String, WebView> webs = new HashMap<>();
    private final Map<String, FrameLayout> overlays = new HashMap<>();
    private FrameLayout overlay;
    private WebView web;
    private boolean interactiveShown, interactiveSeen;

    @PluginMethod
    public void get(PluginCall call) {
        String url = call.getString("url");
        queue.execute(() -> {
            try {
                call.resolve(fetchPage(url));
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    @PluginMethod
    public void getBytes(PluginCall call) {
        String url = call.getString("url");
        queue.execute(() -> {
            try {
                call.resolve(fetchBytes(url));
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    /** What the WebView actually sends: loads a URL and returns the main-frame request headers and navigator.userAgent. */
    @PluginMethod
    public void probe(PluginCall call) {
        String url = call.getString("url");
        queue.execute(() -> {
            try {
                ensureWebView(Uri.parse(url).getHost());
                navigate(url, null);
                awaitClear();
                JSObject out = new JSObject();
                out.put("userAgent", js("navigator.userAgent"));
                out.put("url", js("location.href"));
                out.put("body", js("document.body.innerText"));
                call.resolve(out);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()));
            }
        });
    }

    private JSObject fetchPage(String url) throws Exception {
        String host = Uri.parse(url).getHost();
        ensureWebView(host);
        long begin = System.currentTimeMillis();
        boolean challenged = false;
        interactiveSeen = false;
        pace(host);
        if (warmed.contains(host)) {
            JSObject quick = fetchInPage(url, begin);
            if (quick != null) {
                lastEnd.put(host, System.currentTimeMillis());
                return quick;
            }
        }
        if (!warmed.contains(host)) {
            navigate("https://" + host + "/", null);
            challenged |= awaitClear();
            checkLoad(host);
            if (!isChallenge(js("document.title"))) {
                warmed.add(host);
                lastOkUrl.put(host, js("location.href"));
            }
        }
        String referer = lastOkUrl.containsKey(host) ? lastOkUrl.get(host) : "https://" + host + "/";
        navigate(url, referer);
        boolean cleared = awaitClear();
        challenged |= cleared;
        checkLoad(url);
        if (isChallenge(js("document.title"))) {
            return page(403, begin, true, interactiveSeen);
        }
        if (cleared && !js("location.href").equals(url)) {
            navigate(url, referer);
            awaitClear();
            checkLoad(url);
        }
        lastOkUrl.put(host, js("location.href"));
        lastEnd.put(host, System.currentTimeMillis());
        return page(status, begin, challenged, interactiveSeen);
    }

    private JSObject page(int code, long begin, boolean challenged, boolean interactive) throws Exception {
        JSObject out = new JSObject();
        out.put("status", code);
        out.put("url", js("location.href"));
        out.put("text", js("document.documentElement.outerHTML"));
        out.put("ms", System.currentTimeMillis() - begin);
        out.put("challenged", challenged);
        out.put("interactive", interactive);
        return out;
    }

    /**
     * Same-origin fetch() from the cleared page: no top-level navigation, so no page subresources and no load to cancel (the WebView
     * crash needs a navigation interrupted mid-flight). Null if Cloudflare challenged it, so the caller falls back to a full navigation.
     */
    private JSObject fetchInPage(String url, long begin) throws Exception {
        pendingBytes = new CompletableFuture<>();
        js("fetch(" + org.json.JSONObject.quote(url) + ",{credentials:'include'}).then(function(r){return r.arrayBuffer().then(function(b){"
            + "var m=/charset=([^;]+)/i.exec(r.headers.get('content-type')||'');"
            + "FetchBridge.done(r.status,r.url+(r.headers.get('cf-mitigated')?'#challenged':''),new TextDecoder(m?m[1].trim():'utf-8').decode(b))})})"
            + ".catch(function(e){FetchBridge.done(0,'','')})");
        String[] reply = pendingBytes.get(PAGE_LOAD_MS, TimeUnit.MILLISECONDS);
        int code = Integer.parseInt(reply[0]);
        if (code == 0 || reply[1].endsWith("#challenged") || isChallenge(titleOf(reply[2]))) return null;
        JSObject out = new JSObject();
        out.put("status", code);
        out.put("url", reply[1]);
        out.put("text", reply[2]);
        out.put("ms", System.currentTimeMillis() - begin);
        out.put("challenged", false);
        out.put("interactive", false);
        return out;
    }

    private static String titleOf(String html) {
        Matcher match = TITLE.matcher(html);
        return match.find() ? match.group(1) : "";
    }

    /** Image on a Cloudflare host: fetch() from inside the cleared page so the request carries the browser's cookies and TLS identity. */
    private JSObject fetchBytes(String url) throws Exception {
        String host = Uri.parse(url).getHost();
        ensureWebView(host);
        long begin = System.currentTimeMillis();
        if (!host.equals(Uri.parse(js("location.href")).getHost())) {
            navigate(lastOkUrl.containsKey(host) ? lastOkUrl.get(host) : "https://" + host + "/", null);
            awaitClear();
        }
        pendingBytes = new CompletableFuture<>();
        String script = "fetch(" + org.json.JSONObject.quote(url) + ",{credentials:'include'}).then(function(r){return r.blob().then(function(b){"
            + "var f=new FileReader();f.onload=function(){FetchBridge.done(r.status,b.type,f.result.split(',')[1]||'')};f.readAsDataURL(b)})})"
            + ".catch(function(e){FetchBridge.done(0,String(e),'')})";
        js(script);
        String[] reply = pendingBytes.get(PAGE_LOAD_MS, TimeUnit.MILLISECONDS);
        lastEnd.put(host, System.currentTimeMillis());
        int code = Integer.parseInt(reply[0]);
        JSObject out = new JSObject();
        boolean html = reply[1].startsWith("text/html");
        out.put("status", html ? (code < 400 ? 403 : code) : code);
        out.put("type", reply[1]);
        out.put("base64", html ? "" : reply[2]);
        out.put("ms", System.currentTimeMillis() - begin);
        return out;
    }

    @JavascriptInterface
    public void done(int code, String type, String body) {
        pendingBytes.complete(new String[] {String.valueOf(code), type, body});
    }

    private void pace(String host) throws InterruptedException {
        Long end = lastEnd.get(host);
        if (end != null) Thread.sleep(Math.max(0, HOST_GAP_MS - (System.currentTimeMillis() - end)));
    }

    private static boolean isChallenge(String title) {
        return CHALLENGE.matcher(title).find();
    }

    /** Waits for a challenge to clear, asking the user for help if it does not; true if there was a challenge. */
    private boolean awaitClear() throws Exception {
        long begin = System.currentTimeMillis();
        boolean challenged = false;
        interactiveShown = false;
        while (true) {
            long waited = System.currentTimeMillis() - begin;
            if (started && !"loading".equals(js("document.readyState"))) {
                if (!isChallenge(js("document.title"))) break;
                challenged = true;
            } else if (waited > PAGE_LOAD_MS) {
                break;
            }
            if (challenged && waited > AUTO_CLEAR_MS && !interactiveShown) showOverlay(true);
            if (challenged && waited > AUTO_CLEAR_MS + USER_CLEAR_MS || cancelled) break;
            Thread.sleep(500);
        }
        if (interactiveShown) showOverlay(false);
        interactiveSeen |= interactiveShown;
        cancelled = false;
        return challenged;
    }

    private void navigate(String url, String referer) {
        started = false;
        status = 200;
        loadError = null;
        Map<String, String> headers = new HashMap<>();
        if (referer != null) headers.put("Referer", referer);
        getActivity().runOnUiThread(() -> web.loadUrl(url, headers));
    }

    /** A failed main-frame load shows Chromium's error page, which would otherwise read as a 200 with its HTML. */
    private void checkLoad(String url) throws java.io.IOException {
        if (loadError != null) throw new java.io.IOException(loadError + ": " + url);
    }

    /** Runs a script in the page and returns its JSON-decoded string value; call from a worker thread. */
    private String js(String script) throws Exception {
        CompletableFuture<String> value = new CompletableFuture<>();
        getActivity().runOnUiThread(() -> web.evaluateJavascript(script, value::complete));
        Object parsed = new JSONTokener(value.get(PAGE_LOAD_MS, TimeUnit.MILLISECONDS)).nextValue();
        return parsed == null || parsed.equals(org.json.JSONObject.NULL) ? "" : String.valueOf(parsed);
    }

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    private void ensureWebView(String host) throws InterruptedException {
        CountDownLatch ready = new CountDownLatch(1);
        getActivity().runOnUiThread(() -> {
            if (webs.containsKey(host)) {
                web = webs.get(host);
                overlay = overlays.get(host);
                ready.countDown();
                return;
            }
            web = new WebView(getActivity());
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
                    started = true;
                    status = 200;
                }

                /**
                 * Only the site and Cloudflare's challenge host load. Ad frames refresh themselves, cancelling loads in flight, which trips
                 * the WebView 133 dangling-pointer abort during a long download even when this code never navigates.
                 */
                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    String requested = request.getUrl().getHost();
                    if (host.equals(requested) || "challenges.cloudflare.com".equals(requested)) return null;
                    return new WebResourceResponse("text/plain", "utf-8", 204, "Blocked", null, null);
                }

                @Override
                public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (request.isForMainFrame()) loadError = error.getDescription() + " (" + error.getErrorCode() + ")";
                }

                @Override
                public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                    if (request.isForMainFrame()) status = response.getStatusCode();
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    CookieManager.getInstance().flush();
                }
            });
            buildOverlay();
            webs.put(host, web);
            overlays.put(host, overlay);
            ready.countDown();
        });
        ready.await();
    }

    private void buildOverlay() {
        Button cancel = new Button(getActivity());
        cancel.setText("Cancel");
        cancel.setOnClickListener((view) -> cancelled = true);
        TextView message = new TextView(getActivity());
        message.setText("Complete the check to continue");
        message.setTextColor(Color.WHITE);
        message.setPadding(24, 0, 24, 0);
        LinearLayout bar = new LinearLayout(getActivity());
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setBackgroundColor(Color.BLACK);
        bar.addView(message, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        bar.addView(cancel);
        overlay = new FrameLayout(getActivity());
        overlay.addView(web, new FrameLayout.LayoutParams(-1, -1));
        overlay.addView(bar, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));
        bar.setVisibility(View.GONE);
        overlay.setAlpha(0f);
        overlay.setTag(bar);
        ((ViewGroup) getActivity().findViewById(android.R.id.content)).addView(overlay, 0, new ViewGroup.LayoutParams(-1, -1));
    }

    private void showOverlay(boolean visible) {
        interactiveShown |= visible;
        getActivity().runOnUiThread(() -> {
            ((View) overlay.getTag()).setVisibility(visible ? View.VISIBLE : View.GONE);
            overlay.setAlpha(visible ? 1f : 0f);
            if (visible) overlay.bringToFront();
            else {
                ViewGroup parent = (ViewGroup) overlay.getParent();
                parent.removeView(overlay);
                parent.addView(overlay, 0);
            }
        });
    }
}

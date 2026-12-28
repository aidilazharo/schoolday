package com.schoolday.app;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.view.ViewGroup;
import android.widget.TextView;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Map;

/** Private, packaged offline World. No credentials, bridges or network. */
public class OfflineWorldActivity extends Activity {
    private WebView preview;

    protected boolean available() { return BuildConfig.SCHOOLDAY_WORLD_CUTOVER && BuildConfig.OFFLINE_WORLD_STAGED; }

    private static java.util.function.BooleanSupplier pendingSession;
    private java.util.function.BooleanSupplier currentSession;
    private static long pendingUntil;
    private static long generation;
    private long activeGeneration;
    private long deadline;
    static synchronized void revoke() { authorize(0,null); }
    static synchronized void authorize(long ttl, java.util.function.BooleanSupplier session) {
        pendingSession = session;
        generation++;
        pendingUntil = ttl > 0 && ttl <= 60000 ? android.os.SystemClock.elapsedRealtime()+ttl : 0;
    }
    private boolean expired() {
        return currentSession == null || !currentSession.getAsBoolean() || generation != activeGeneration || android.os.SystemClock.elapsedRealtime() >= deadline;
    }
    private final Runnable expire = new Runnable() {
        public void run() {
            if (isDestroyed() || isFinishing()) return;
            if (expired()) { finish(); return; }
            getWindow().getDecorView().postDelayed(this, Math.min(250,Math.max(1,deadline-android.os.SystemClock.elapsedRealtime())));
        }
    };

    @Override protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        synchronized (OfflineWorldActivity.class) {
            currentSession = pendingSession; pendingSession = null;
            deadline = pendingUntil; pendingUntil = 0; activeGeneration = generation;
        }
        if (savedState != null || expired() || !available()) { finish(); return; }
        getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
        expire.run();
        try (InputStream ignored = getAssets().open("schoolday-world/index.html")) {
            // The complete local package was staged into this APK.
        } catch (IOException missing) {
            TextView unavailable = new TextView(this);
            unavailable.setText("Schoolday World is not available in this build.");
            setContentView(unavailable);
            return;
        }

        preview = new WebView(this);
        WebSettings settings = preview.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        preview.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.isForMainFrame() || !"GET".equals(request.getMethod())
                    || !OfflineWorldRoutes.ENTRY.equals(request.getUrl().toString());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                OfflineWorldRoutes.Asset asset = OfflineWorldRoutes.asset(request.getMethod(), request.getUrl().toString());
                if (asset != null) {
                    try {
                        return new WebResourceResponse(asset.mime, "UTF-8", 200, "OK",
                            assetHeaders(),
                            getAssets().open(asset.path));
                    } catch (IOException ignored) {
                        // No network fallback for an absent packaged resource.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                    java.util.Collections.singletonMap("Cache-Control", "no-store"), new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(preview);
        preview.loadUrl(OfflineWorldRoutes.ENTRY);
    }

    private static Map<String,String> assetHeaders() {
        Map<String,String> headers = new java.util.HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("X-Content-Type-Options", "nosniff");
        return headers;
    }

    // Package-private accessor for the optional instrumented smoke test.
    WebView previewForTest() { return preview; }

    @Override protected void onPause() {
        if (preview != null) preview.onPause();
        super.onPause();
        finish();
    }

    @Override protected void onResume() {
        super.onResume();
        if (expired()) { finish(); return; }
        if (preview != null) preview.onResume();
    }

    @Override protected void onDestroy() {
        if (preview != null) {
            preview.stopLoading();
            if (preview.getParent() instanceof ViewGroup) ((ViewGroup) preview.getParent()).removeView(preview);
            preview.destroy();
            preview = null;
        }
        currentSession = null;
        super.onDestroy();
    }
}

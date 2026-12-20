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

/** Synthetic debug fixture only. Not available to external callers or release builds. */
public final class WorldLabActivity extends Activity {
    private WebView preview;

    @Override protected void onCreate(Bundle savedState) {
        super.onCreate(savedState);
        try (InputStream ignored = getAssets().open("schoolday-world/index.html")) {
            // The optional staging directory was wired into this debug APK.
        } catch (IOException missing) {
            TextView unavailable = new TextView(this);
            unavailable.setText("Internal World assets are not staged in this debug build.");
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
                    || !WorldLabRoutes.ENTRY.equals(request.getUrl().toString());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                WorldLabRoutes.Asset asset = WorldLabRoutes.asset(request.getMethod(), request.getUrl().toString());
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
        preview.loadUrl(WorldLabRoutes.ENTRY);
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
    }

    @Override protected void onResume() {
        super.onResume();
        if (preview != null) preview.onResume();
    }

    @Override protected void onDestroy() {
        if (preview != null) {
            preview.stopLoading();
            if (preview.getParent() instanceof ViewGroup) ((ViewGroup) preview.getParent()).removeView(preview);
            preview.destroy();
            preview = null;
        }
        super.onDestroy();
    }
}

package com.schoolday.app;

/** Exact routes for the Schoolday World offline asset host. */
final class OfflineWorldRoutes {
    static final String BASE = "https://appassets.androidplatform.net/assets/schoolday-world/";
    static final String ENTRY = BASE + "index.html";

    static final class Asset {
        final String path;
        final String mime;
        Asset(String path, String mime) { this.path = path; this.mime = mime; }
    }

    private OfflineWorldRoutes() {}

    static Asset asset(String method, String url) {
        if (!"GET".equals(method) || url == null || !url.startsWith(BASE)) return null;
        switch (url.substring(BASE.length())) {
            case "index.html": return new Asset("schoolday-world/index.html", "text/html");
            case "assets/entry.js": return new Asset("schoolday-world/assets/entry.js", "text/javascript");
            case "assets/entry.css": return new Asset("schoolday-world/assets/entry.css", "text/css");
            default: return null;
        }
    }
}

package com.schoolday.app;

final class WorldLabRoutesCheck {
    private static void check(boolean result) {
        if (!result) throw new AssertionError("Unexpected World asset route");
    }

    public static void main(String[] args) {
        check(WorldLabRoutes.asset("GET", WorldLabRoutes.ENTRY).mime.equals("text/html"));
        check(WorldLabRoutes.asset("GET", WorldLabRoutes.BASE + "assets/entry.js").path.equals("schoolday-world/assets/entry.js"));
        check(WorldLabRoutes.asset("GET", WorldLabRoutes.BASE + "assets/entry.css").mime.equals("text/css"));
        check(WorldLabRoutes.asset("GET", WorldLabRoutes.BASE + "missing.json") == null);
        check(WorldLabRoutes.asset("GET", "https://example.invalid/index.html") == null);
        check(WorldLabRoutes.asset("POST", WorldLabRoutes.ENTRY) == null);
        check(WorldLabRoutes.asset("GET", WorldLabRoutes.ENTRY + "?preview=1") == null);
        check(WorldLabRoutes.asset("GET", "file:///index.html") == null);
        System.out.println("8 Android World route assertions passed.");
    }
}

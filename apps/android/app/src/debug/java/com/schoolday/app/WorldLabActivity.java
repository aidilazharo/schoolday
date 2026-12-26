package com.schoolday.app;

/** Existing private debug-only fixture; uses the same restricted offline host. */
public final class WorldLabActivity extends OfflineWorldActivity {
    @Override protected boolean available() {
        return BuildConfig.DEBUG && BuildConfig.OFFLINE_WORLD_STAGED;
    }
}

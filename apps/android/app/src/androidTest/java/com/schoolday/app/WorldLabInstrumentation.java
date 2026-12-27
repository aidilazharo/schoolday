package com.schoolday.app;

import android.app.Activity;
import android.graphics.Rect;
import android.os.SystemClock;
import android.view.MotionEvent;
import android.view.InputDevice;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;
import android.view.accessibility.AccessibilityNodeInfo;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Run only in the opt-in Android emulator or debug-device integration test. */
public final class WorldLabInstrumentation extends Instrumentation {
    @Override public void onCreate(Bundle args) {
        super.onCreate(args);
        start();
    }

    @Override public void onStart() {
        Bundle result = new Bundle();
        int status = Activity.RESULT_CANCELED;
        try (java.io.InputStream js = getContext().getAssets().open("checkpoint.js");
             java.util.Scanner scanner = new java.util.Scanner(js, "UTF-8")) {
            String driver = scanner.useDelimiter("\\A").next();
            JoinedMetadataDeviceFixture.exercise(getTargetContext());
            exerciseMenu(driver, false, false);
            exerciseMenu(driver, true, false);
            exerciseMenu(driver, true, true);
            result.putString("stream", "World checkpoint reopened; joined metadata Android Keystore lifecycle passed");
            status = Activity.RESULT_OK;
        } catch (Exception | AssertionError problem) {
            result.putString("stream", problem.toString());
        } finally {
            finish(status, result);
        }
    }

    private AccessibilityNodeInfo find(AccessibilityNodeInfo node, String text) {
        if (node == null) return null;
        if (text.equals(String.valueOf(node.getContentDescription()))) return node;
        if (node.getText() != null && java.util.Arrays.asList(node.getText().toString().split("\n")).contains(text)) return node;
        for (int i = 0; i < node.getChildCount(); i++) {
            AccessibilityNodeInfo match = find(node.getChild(i), text);
            if (match != null) return match;
        }
        return null;
    }

    // Selected Compose tabs may reject accessibility ACTION_CLICK. Tap their visible bounds.
    private void tapTab(AccessibilityNodeInfo node) {
        Rect rect = new Rect();
        node.getBoundsInScreen(rect);
        if (rect.isEmpty()) throw new AssertionError("Connect has no visible bounds");
        long down = SystemClock.uptimeMillis();
        for (int action : new int[]{MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP}) {
            MotionEvent event = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action,
                rect.centerX(), rect.centerY(), 0);
            event.setSource(InputDevice.SOURCE_TOUCHSCREEN);
            try { sendPointerSync(event); } finally { event.recycle(); }
            SystemClock.sleep(60);
        }
    }

    private void exerciseMenu(String driver, boolean staged, boolean reopen) throws Exception {
        Intent intent = new Intent(getTargetContext(), GamesFixtureActivity.class)
            .putExtra("staged", staged).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        Activity menu = startActivitySync(intent);
        ActivityMonitor monitor = addMonitor((BuildConfig.SCHOOLDAY_WORLD_CUTOVER ? OfflineWorldActivity.class : WorldLabActivity.class).getName(), null, false);
        try {
            // Wait for the fixture's own accessibility window after a cold boot.
            // Do not tap system setup, permission, or keyguard windows.
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(60);
            String lastWindowPackage = "none";
            String lastWindowClass = "none";
            boolean openedConnect = false, selectedGames = false;
            while (System.nanoTime() < deadline) {
                Thread.sleep(150);
                AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
                if (root == null) continue;
                lastWindowPackage = String.valueOf(root.getPackageName());
                lastWindowClass = String.valueOf(root.getClassName());
                if (!getTargetContext().getPackageName().equals(lastWindowPackage)) continue;
                if (!openedConnect) {
                    AccessibilityNodeInfo connect = find(root, "Connect");
                    if (connect != null && connect.isVisibleToUser()) {
                        tapTab(connect);
                        openedConnect = true;
                    }
                    continue;
                }
                if (find(root, "Legacy games") == null) {
                    AccessibilityNodeInfo games = find(root, "Games");
                    while (games != null && !games.isClickable()) games = games.getParent();
                    if (games != null) selectedGames = games.performAction(AccessibilityNodeInfo.ACTION_CLICK);
                    continue;
                }
                AccessibilityNodeInfo play = find(root, "Play Schoolday World offline");
                if (!staged) {
                    if (play != null) throw new AssertionError("World available after rollback");
                    return;
                }
                while (play != null && !play.isClickable()) play = play.getParent();
                if (play == null || !play.performAction(AccessibilityNodeInfo.ACTION_CLICK)) continue;
                OfflineWorldActivity preview = (OfflineWorldActivity) monitor.waitForActivityWithTimeout(10000);
                if (preview == null) throw new AssertionError("Games did not open World");
                play(preview, driver, reopen);
                return;
            }
            throw new AssertionError("Games launcher timeout, Connect tapped=" + openedConnect + ", Games selected=" + selectedGames + ", staged=" + staged
                + ", window package=" + lastWindowPackage + ", class=" + lastWindowClass);
        } finally {
            removeMonitor(monitor);
            runOnMainSync(menu::finish);
            waitForIdleSync();
        }
    }

    private void play(OfflineWorldActivity preview, String driver, boolean reopen) throws Exception {
        try {
            WebView web = preview.previewForTest();
            if (web == null) throw new AssertionError("World lab assets are not staged");
            String script = driver + "(" + reopen + ")";
            long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(60);
            AtomicReference<String> value = new AtomicReference<>();
            while (System.nanoTime() < end) {
                CountDownLatch ready = new CountDownLatch(1);
                runOnMainSync(() -> web.evaluateJavascript(script,
                    answer -> { value.set(answer); ready.countDown(); }));
                if (!ready.await(10, TimeUnit.SECONDS)) throw new AssertionError("WebView timeout");
                if ("\"passed\"".equals(value.get())) return;
                Thread.sleep(150);
            }
            throw new AssertionError("World reopen=" + reopen + ": " + value.get());
        } finally {
            runOnMainSync(preview::finish);
            waitForIdleSync();
        }
    }
}

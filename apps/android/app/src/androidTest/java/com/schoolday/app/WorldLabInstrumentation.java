package com.schoolday.app;

import android.app.Activity;
import android.app.Instrumentation;
import android.content.Intent;
import android.os.Bundle;
import android.webkit.WebView;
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
            play(driver, false);
            play(driver, true);
            result.putString("stream", "World checkpoint reopened");
            status = Activity.RESULT_OK;
        } catch (Exception | AssertionError problem) {
            result.putString("stream", problem.toString());
        } finally {
            finish(status, result);
        }
    }

    private void play(String driver, boolean reopen) throws Exception {
        Intent intent = new Intent(getTargetContext(), WorldLabActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        WorldLabActivity preview = (WorldLabActivity) startActivitySync(intent);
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

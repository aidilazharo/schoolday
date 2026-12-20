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
        WorldLabActivity preview = null;
        int status = Activity.RESULT_CANCELED;
        try {
            Intent intent = new Intent(getTargetContext(), WorldLabActivity.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            preview = (WorldLabActivity) startActivitySync(intent);
            WorldLabActivity launched = preview;
            WebView web = launched.previewForTest();
            if (web == null) throw new AssertionError("World lab assets are not staged");
            long end = System.nanoTime() + TimeUnit.SECONDS.toNanos(30);
            boolean rendered = false;
            while (System.nanoTime() < end) {
                CountDownLatch ready = new CountDownLatch(1);
                AtomicReference<String> value = new AtomicReference<>();
                runOnMainSync(() -> web.evaluateJavascript(
                    "Array.from(document.querySelectorAll('#root button')).some(b=>b.textContent.trim()==='Practice obstacle course')",
                    answer -> { value.set(answer); ready.countDown(); }));
                if (ready.await(2, TimeUnit.SECONDS) && "true".equals(value.get())) {
                    rendered = true;
                    break;
                }
                Thread.sleep(250);
            }
            if (!rendered) throw new AssertionError("Packaged World UI did not render");
            result.putString("stream", "Android debug World loaded its local practice controls.");
            status = Activity.RESULT_OK;
        } catch (Exception | AssertionError problem) {
            result.putString("stream", problem.toString());
        } finally {
            if (preview != null) {
                WorldLabActivity opened = preview;
                runOnMainSync(opened::finish);
            }
            finish(status, result);
        }
    }
}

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
            exerciseJoinedMetadataScreen();
            exerciseMenu(driver, false, false);
            exerciseMenu(driver, true, false);
            exerciseMenu(driver, true, true);
            result.putString("stream", "World checkpoint reopened within session; signed eligibility and fresh relaunch passed; joined metadata Android Keystore lifecycle passed; joined metadata read-only navigation and retirement UI passed");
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

    private AccessibilityNodeInfo awaitFixtureText(String text) throws Exception {
        long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(10);
        while (System.nanoTime() < deadline) {
            AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
            if (root != null && getTargetContext().getPackageName().equals(String.valueOf(root.getPackageName()))) {
                AccessibilityNodeInfo node = find(root, text);
                if (node != null && node.isVisibleToUser()) return node;
            }
            Thread.sleep(100);
        }
        throw new AssertionError("Joined metadata fixture missing: " + text);
    }

    private void assertAbsent(String text) {
        AccessibilityNodeInfo root = getUiAutomation().getRootInActiveWindow();
        AccessibilityNodeInfo node = find(root, text);
        if (node != null && node.isVisibleToUser()) throw new AssertionError("Unexpected visible metadata/action: " + text);
    }

    private boolean hasEditable(AccessibilityNodeInfo node) {
        if (node == null) return false;
        if (node.isVisibleToUser() && node.isEditable()) return true;
        for (int i = 0; i < node.getChildCount(); i++) {
            if (hasEditable(node.getChild(i))) return true;
        }
        return false;
    }

    private void openFixtureMetadata(String label) throws Exception {
        AccessibilityNodeInfo group = awaitFixtureText(label);
        while (group != null && !group.isClickable()) group = group.getParent();
        if (group == null || !group.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            throw new AssertionError("Saved metadata row is not navigable");
        }
        awaitFixtureText("Back to saved groups");
        awaitFixtureText(label);
        awaitFixtureText("Synthetic fixture school");
        awaitFixtureText("class");
        assertAbsent("Send");
        assertAbsent("Join");
        if (hasEditable(getUiAutomation().getRootInActiveWindow())) {
            throw new AssertionError("Read-only metadata detail exposed editable content");
        }
    }

    private void expectRetiredMetadata(String oldName) throws Exception {
        awaitFixtureText("Offline joined groups");
        awaitFixtureText("No currently authorized saved groups.");
        assertAbsent(oldName);
        assertAbsent("Back to saved groups");
    }

    private void exerciseJoinedMetadataScreen() throws Exception {
        Intent intent = new Intent(getTargetContext(), JoinedMetadataUiFixtureActivity.class)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        JoinedMetadataUiFixtureActivity activity = (JoinedMetadataUiFixtureActivity) startActivitySync(intent);
        try {
            awaitFixtureText("Offline joined groups");
            openFixtureMetadata("Synthetic fixture alpha");
            runOnMainSync(activity::expireFixtureGrant);
            expectRetiredMetadata("Synthetic fixture alpha");

            runOnMainSync(activity::seedFixtureGrant);
            openFixtureMetadata("Synthetic fixture alpha");
            runOnMainSync(activity::switchFixtureAccount);
            expectRetiredMetadata("Synthetic fixture alpha");

            runOnMainSync(activity::seedFixtureGrant);
            openFixtureMetadata("Synthetic fixture beta");
            runOnMainSync(activity::revokeFixtureMembership);
            expectRetiredMetadata("Synthetic fixture beta");

            runOnMainSync(activity::seedFixtureGrant);
            openFixtureMetadata("Synthetic fixture beta");
            runOnMainSync(activity::signOutFixture);
            expectRetiredMetadata("Synthetic fixture beta");

            runOnMainSync(activity::seedFixtureGrant);
            openFixtureMetadata("Synthetic fixture beta");
            // Actual Activity pause/resume, without any real service or account.
            Activity other = startActivitySync(new Intent(getTargetContext(), GamesFixtureActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            try { awaitFixtureText("Chats"); }
            finally { runOnMainSync(other::finish); waitForIdleSync(); }
            expectRetiredMetadata("Synthetic fixture beta");
        } finally {
            runOnMainSync(activity::finish);
            waitForIdleSync();
        }
    }

    private void pressWorld(String label) throws Exception {
        // Recomposition replaces virtual Compose nodes on each account switch.
        // Use the same real pointer events as the Connect tab, never a stale node ID.
        long end = SystemClock.elapsedRealtime()+10000;
        while (SystemClock.elapsedRealtime()<end) {
            AccessibilityNodeInfo node = awaitFixtureText(label);
            if (node.isEnabled() && node.isVisibleToUser() &&
                getTargetContext().getPackageName().equals(String.valueOf(node.getPackageName()))) {
                tapTab(node);
                waitForIdleSync();
                return;
            }
            Thread.sleep(100);
        }
        throw new AssertionError("No enabled control: "+label);
    }

    private void switchWorld(GamesFixtureActivity menu, String actor) throws Exception {
        runOnMainSync(() -> menu.switchTo(actor));
        waitForIdleSync();
        long deadline=SystemClock.elapsedRealtime()+5000;
        while(!actor.equals(menu.renderedActor()) && SystemClock.elapsedRealtime()<deadline)Thread.sleep(100);
        if(!actor.equals(menu.renderedActor()))throw new AssertionError("Account switch did not render: "+actor);
        getUiAutomation().waitForIdle(250,5000);
        awaitFixtureText("Play Schoolday World offline");
    }

    private void denyWorld(GamesFixtureActivity menu, ActivityMonitor monitor, String actor) throws Exception {
        switchWorld(menu,actor);
        int before = menu.launches();
        int hits = monitor.getHits();
        pressWorld("Play Schoolday World offline");
        try { awaitFixtureText("Verified student access required."); }
        catch(AssertionError e) { throw new AssertionError("Missing denial for "+actor+" after "+(menu.launches()-before)+" requests",e); }
        if(menu.launches()!=before+1 || monitor.getHits()!=hits)
            throw new AssertionError("Expected fresh denial for "+actor);
    }

    private void checkControl(GamesFixtureActivity menu,String label,String action) throws Exception {
        pressWorld(label);
        long until = SystemClock.elapsedRealtime()+5000;
        while(!action.equals(menu.lastAction()) && SystemClock.elapsedRealtime()<until) Thread.sleep(100);
        if(!action.equals(menu.lastAction()))throw new AssertionError("Missing action "+action);
        awaitFixtureText("Recorded.");
    }

    private void verifyWorldAccess(GamesFixtureActivity menu, ActivityMonitor monitor) throws Exception {
        for(String actor:new String[]{"adult","guest","expired","revoked","guardian","teacher"})
            denyWorld(menu,monitor,actor);
        switchWorld(menu,"guardian");
        pressWorld("Check my World controls");
        checkControl(menu,"Withdraw World consent","revoke");
        switchWorld(menu,"teacher");
        pressWorld("Check my World controls");
        checkControl(menu,"Pause access","pause");
        checkControl(menu,"Uphold","review");
        switchWorld(menu,"student");
        pressWorld("Check my World controls");
        checkControl(menu,"Report safety concern","report");
        checkControl(menu,"Block other player","block");
        switchWorld(menu,"short");
        pressWorld("Play Schoolday World offline");
        OfflineWorldActivity brief=(OfflineWorldActivity)monitor.waitForActivityWithTimeout(10000);
        if(brief==null || brief.previewForTest()==null)throw new AssertionError("Short grant did not launch");
        long until=SystemClock.elapsedRealtime()+10000;
        while(!brief.isFinishing() && SystemClock.elapsedRealtime()<until)Thread.sleep(100);
        if(!brief.isFinishing())throw new AssertionError("Expired World stayed open");
        awaitFixtureText("Legacy games");
        switchWorld(menu,"student");
        pressWorld("Play Schoolday World offline");
        OfflineWorldActivity active=(OfflineWorldActivity)monitor.waitForActivityWithTimeout(10000);
        if(active==null || active.previewForTest()==null)throw new AssertionError("Student grant did not launch");
        runOnMainSync(()->menu.switchTo("revoked"));
        until=SystemClock.elapsedRealtime()+10000;
        while(!active.isFinishing() && SystemClock.elapsedRealtime()<until)Thread.sleep(100);
        if(!active.isFinishing())throw new AssertionError("Account change retained World");
        awaitFixtureText("Legacy games");
        denyWorld(menu,monitor,"revoked");
        switchWorld(menu,"student");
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
                GamesFixtureActivity fixture=(GamesFixtureActivity)menu;
                if(!reopen)verifyWorldAccess(fixture,monitor);
                else switchWorld(fixture,"second");
                int calls=fixture.launches();
                pressWorld("Play Schoolday World offline");
                OfflineWorldActivity preview = (OfflineWorldActivity) monitor.waitForActivityWithTimeout(10000);
                if (preview == null) throw new AssertionError("Games did not open World");
                if(fixture.launches()!=calls+1)throw new AssertionError("Grant not refreshed");
                play(preview, driver, reopen);
                awaitFixtureText("Legacy games");
                denyWorld(fixture,monitor,"revoked");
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

# Schoolday Games
Connect → Games. No new bottom navigation category. Browser implementation: chess.js legal moves and draw detection, TypeScript Tic-Tac-Toe, Babylon.js WebGL block world with two avatars, bounds and orbit camera. Local chess and Tic-Tac-Toe are pass-and-play; local world is single-player. No Roblox platform integration or user-created worlds.

## Multiplayer lab
Run apps/signalling with Node 22: npm install, npm test, npm start. The same service accepts /games and /calls on separate WebSocket routes. For two remote testers deploy behind HTTPS/WSS with exact CALL_ORIGINS and keep the internal port private. Enter wss://your-host/games, or ws://localhost:8788/games for local development. A LAN deployment can operate without internet once assets are loaded, but needs reachable TLS and a correctly configured origin. The client does not discover LAN servers or send games over LoRa yet.

Select a game and private multiplayer, generate a random 256-bit code, share privately with the other adult tester, select opposite seats, join. Server enforces two participants, turn ownership, revision checks, chess legality, occupied cells, bounded movement and request limits. Rooms expire after 30 minutes or when a peer disconnects. No real identity or verified relationship binding; room code is a bearer capability. Do not use actual student data or expose this lab as a production service.

## Pending
Native Swift/Kotlin entries are previews, not WebView integrations. Production requires device identity, guardian/relationship authorization, abuse controls, reconnection, persistence, verified LAN and real device tests, DataChannel/LoRa transport, and larger world infrastructure. No public matchmaking, messaging, point stakes, paid cosmetics, leaderboards or tournaments. Kindergarten is excluded from the module; older minors can play locally only. Game time controls are not OS-enforced.

## Benchmark
Schoolday World now includes a local six-marker collection quest, WebGL default / experimental WebGPU, 20/30/60 FPS caps, foreground-only rendering and a repeatable 60-second orbit benchmark with JSON results. No server required for the quest or benchmark. WebGPU is not the verified offline path. See docs/game-engine-audit.md.

In the local World lab, choose Schoolday World and tab to the named movement controls. Arrow keys or WASD move the avatar while those controls have focus; touch buttons and drag-to-orbit still work. Shortcuts, typing outside the controls, and multiplayer are unaffected. This is a scoped lab improvement, not the production Tic-Tac-Toe replacement or a native release.

Automated local World checks: from `apps/app`, run
`node --test tests/world-keyboard.test.mts tests/world-bench.test.mts`.
With Playwright Chromium installed, run `node scripts/check-world-keyboard.mjs`
(or use `SCHOOLDAY_TEST_CHROMIUM` to select a local Chromium binary). The
browser fixture blocks external requests and verifies the same local marker is
reachable through both on-screen buttons and keyboard controls.

**Obstacle practice** is a separate, explicitly selected local World mode. In the web Games lab, choose a
**Practice avatar** color (saved on this browser), or choose **Use text-only
practice** to run the course without a 3D renderer. **Describe next step**
announces one direction from the current position without moving the avatar.
These controls are local-only and do not change connected games or native launchers.

Guide the avatar around two fixed barriers to the visible checkpoint, then the
next marker. Return to the most recent checkpoint or start this course again.
Practice changes no collection quest progress, benchmark results, points, or
private multiplayer gameplay. The unit
test models the complete reachable route and the local browser fixture checks
collision, checkpoint credit, return and restart using the real WebGL UI.

After reaching a checkpoint, choose **Save checkpoint** to keep only the
course format version and reached checkpoint number in this browser’s
fictional World lab. **Resume saved checkpoint** restores the canonical spawn
after reopening; no account, position, history, or timestamp is stored.
**Restart obstacle course** resets the current attempt without overwriting a
previous explicit save. **Forget saved checkpoint** removes that save without
changing current play. An invalid or unavailable save never changes current
practice and does not fall back to any network service.

The private web lab starts a renderer benchmark only while the canvas is visible. If the page or canvas leaves view while an initial battery sample is pending, the run is rejected without resetting the quest. Internal native builds can bundle this renderer. The signed-in Games screen retains Tic-Tac-Toe.

## Internal Android and iOS asset handoff

From `apps/app`, run `node scripts/stage-world-lab.mjs NEW_OUTPUT_DIRECTORY`.
It builds the local fixture once and stages byte-identical copies under
`android/assets/schoolday-world` and `ios/resources/schoolday-world`.
`layout.json` names the local entry points. The command refuses to overwrite an
existing destination. `node scripts/check-world-package.mjs` serves the staged
copies in local Chromium and checks touch controls and checkpoint restore at
phone and tablet sizes. The Android debug build consumes the Android copy. The simulator uses the single-file variant below.

### Android emulator preview (debug only)

1. Stage the World lab into a new directory with the command above.
2. With a local Android emulator running and the normal Android SDK/Gradle
   installed, set `SCHOOLDAY_INTERNAL_WORLD_STAGE` to the absolute staging
   directory. From the repository root, run
   `gradle -p apps/android :app:installDebug :app:installDebugAndroidTest`, then
   `adb shell am instrument -w com.schoolday.aidilazhar.test/com.schoolday.app.WorldLabInstrumentation`.
   The opt-in instrumentation opens the non-exported debug Activity. Look for
   `Android debug World loaded its local practice controls.` and
   `INSTRUMENTATION_CODE: -1` together.
3. Run `bash scripts/test-android-world-lab.sh` with JDK 17 or newer for the
   standalone route tests. The preview serves only the three staged assets at
   an Android-local HTTPS origin. It adds no JavaScript bridge,
   external connection, account lookup or release assets.

The iOS staging copy is unchanged and is not yet wired to an iOS app target.

### Single-file iOS preview fixture

From `apps/app`, run
`node scripts/build-world-ios-document.mjs /tmp/schoolday-world.html` with a
destination that does not already exist. This creates one offline HTML file
with inlined styles and JavaScript, no module downloads, and a content policy
that allows only its bundled script. It is separate from the multi-file Android
test package.

`node scripts/check-world-ios-document.mjs` runs the fixture offline from a
local file in Playwright Chromium and checks touch movement and explicit
checkpoint restore. It is not proof of iOS WKWebView behavior; launch, storage
persistence and runtime behavior still need verification in an iOS simulator
or on a device before wiring it into the iOS app.

### Recovering from unavailable graphics

In the web lab, retry 3D graphics on a fresh canvas, use WebGL if experimental
WebGPU failed, or open local Chess without leaving the local game mode. These
actions do not overwrite an explicitly saved obstacle checkpoint. Tic-Tac-Toe
remains the default. The internal Chromium fixture forces WebGL initialization
to fail, checks the Chess fallback, then restores WebGL and resumes the saved
checkpoint explicitly.

### Web World rollback switch

For an internal web build, set `VITE_SCHOOLDAY_WORLD_LAB_ENABLED=false` before
building to hide World without touching local Chess, Tic-Tac-Toe, or saved
checkpoints. The default build keeps World available. The switch is build-time
and web-only, and does not change permissions, the relay, or native launchers.
From `apps/app`, run `SCHOOLDAY_TEST_WORLD_DISABLED=true node scripts/check-world-keyboard.mjs`
with Playwright Chromium to check the opt-out; omit the variable for ordinary
World/Fallback coverage. This does not require changing any publishing setting.

## Signed-in Games preview

Choose **Play Schoolday World offline** from Games, then **Practice obstacle course**.
The preview uses device-local practice data. It receives no login token and awards no points.
Use Back to return to Tic-Tac-Toe. There is no match cutover.

* Web builds opt in with `VITE_SCHOOLDAY_OFFLINE_WORLD=true`. Omit it to roll back.
  Run `node scripts/check-live-world.mjs` from `apps/app` with Playwright Chromium.
* Android debug builds opt in with the staging variable above. Unset it and rebuild to roll back.
* In a clean simulator checkout, generate the single-file document at
  `apps/ios/Schoolday/OfflineWorld.html` before XcodeGen. The Debug view loads
  that file in WKWebView with read access limited to the document. Omit the file
  and regenerate to roll back. Keep the generated file out of release checkouts.

## SD-039: coordinated offline World cutover

The cutover is a separately controlled feature, default **off**. The same
approved offline World bundle is available to the web client and, when staged,
to Android and iOS signed builds. Existing private debug fixtures remain
debug-only. The packaged Android activity is private, disabled without the
opt-in, and uses the exact same restricted asset host; the iOS host loads only
its self-contained bundled document, with no credential or networking bridge.

### Non-live verification

* Enable `VITE_SCHOOLDAY_WORLD_CUTOVER=true` for a disposable web build.
  `node scripts/check-live-world.mjs` exercises the new World-first entry,
  completed match history and balance, no new game button, and the pre-cutover
  rollback case. The local Games lab still offers Chess (including the
  graphics-failure fallback); it no longer offers new Tic-Tac-Toe games in
  cutover mode.
* Run the native development workflows. Android uses an explicitly staged
  package and `SCHOOLDAY_WORLD_CUTOVER=true` in an additional disposable
  emulator build, verifies both merged manifests and the exact unsigned
  release assets. iOS stages the distinct `SchooldayWorldCutover.html` in an
  additional simulator build, exercises the offline checkpoint again, and
  checks the unsigned Release build contains the exact resource.
* The API unit and migrated disposable PostgreSQL tests exercise the
  `SCHOOLDAY_WORLD_CUTOVER=true` policy: a new legacy game ID cannot create a
  row, owner retries of existing IDs are idempotent, pending invitations
  can still be accepted, and authorized existing games can finish without
  changing the historical activity point rules. The private demo signalling
  test verifies a new legacy room is rejected and Chess remains available.

### Release ordering and rollback (separate from development)

Do not activate the cutover solely because a candidate exists. First verify
the complete non-live test matrix and the existing release-isolation, schema
and publication gates. Then the existing release pipelines can opt in to
client packaging with repository variable `SCHOOLDAY_WORLD_CUTOVER=true`;
the web build maps it to `VITE_SCHOOLDAY_WORLD_CUTOVER`. On other web hosts the
same build variable must be supplied. The signed pipelines compare the
packaged bytes against the locally generated assets; no new credentials are
needed. Verify the supported clients have the new offline experience before
enabling `SCHOOLDAY_WORLD_CUTOVER=true` on the API and private demo relay.
Drain active ephemeral demo rooms before restarting their relay (the existing
demo does not persist rooms across process restarts). Real historical API
games and point records are never migrated, deleted or rewritten for cutover.
A rollback disables the explicit opt-in and rebuilds the clients; it does not
erase World checkpoints, match history or point balances.

## SD-092 offline catalogue

Open Games, enter Schoolday World, then expand Court passing drill.
Download drill selects the built-in course. Download Return Pass on web
requests a fixed versioned JSON file from this app's own HTTPS base path.
The browser sends no cookies, account token or referrer. Redirects are
disabled. The reader enforces a 1,024-byte limit on the decoded response
stream and a ten-second timeout. The JSON envelope and embedded GLB must
match the exact local catalogue entry before installation and on reopening.
Only grid coordinates drive play. No external models or scripts are loaded.

The Android package and iOS document carry the same course, labelled
Install Return Pass, so both remain usable without network access or a
native bridge. Updating the catalogue requires a reviewed application build.
One device-local slot is shared across courses. Open drill restarts the saved
route, even offline. Remove drill clears the slot. Cancellation, damaged
downloads and quota failures leave the previous slot intact. No scores or
identity data are written by this drill.

Run the app unit suite and the four browser checks in the SD-092 reviewed
candidate job. The file-origin and hosted package checks exercise the native
content in Chromium. Native shell builds and simulator checks run separately.

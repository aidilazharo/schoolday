# SD-092 Block Bridge

Open Block Bridge inside the enabled offline Schoolday World. The web client
and the bundled Android and iOS documents render the same OfflineWorld entry.
The private multiplayer lab has no Block Bridge controls.

Place up to four blocks on the 4×4 board with touch, pointer or keyboard.
Remove a misplaced block before adding another at the limit. Only an exact
match completes the challenge. Completion grants no rewards.

Save bridge writes only a fixed challenge ID, version and sorted coordinates
to local storage. This is device-local practice shared by users of that storage
context. Restore is explicit and recomputes completion. Invalid, duplicate,
oversized and foreign saves leave the current board unchanged. Clear board
resets play. Forget saved bridge removes only the bridge save.

From apps/app, run the following checks with Playwright Chromium installed.

- `node --experimental-strip-types --test tests/world-block-challenge.test.mts` checks the model.
- `node scripts/check-world-block-challenge.mjs` checks keyboard play and save recovery.
- `node scripts/check-world-package.mjs` checks the staged documents under both native asset prefixes in Chromium.

This activity uses no downloads, network requests or account data.

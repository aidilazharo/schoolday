# SD-092: internal Block Bridge challenge

This standalone text preview adds one fixed practice challenge to a fixture
catalogue. The target is separate from the player's 4×4 board. Players can add
or remove up to four blocks with the keyboard or pointer. Completion requires
the exact pattern and grants no reward.

The deterministic model serializes only the fixed challenge ID, version, and
occupied cells. It rejects invalid, duplicate, oversized, or foreign data
and recomputes completion after restore. The preview checkpoint is in memory
only. Reloading clears both board and checkpoint.

From `apps/app`, run the focused unit tests with
`node --experimental-strip-types --test tests/world-block-challenge.test.mts`.
Run `node scripts/check-world-block-challenge.mjs` with local Playwright
Chromium for the keyboard and checkpoint smoke test. Set
`SCHOOLDAY_TEST_CHROMIUM` to use an existing Chromium executable. The browser
fixture blocks external requests.

No shipped catalogue, content download, World route, native client,
multiplayer, payment, or production access was added. SD-090 and SD-091 remain
unverified prerequisites.

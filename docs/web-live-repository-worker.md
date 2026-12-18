# SD-008: asynchronous web data repositories

The production LiveApp uses a dedicated module worker for schema preparation,
public catalogue IndexedDB reads and writes, and encrypted outbox operations.
DB names, stores, validation, and transaction semantics are unchanged. Browsers
without Worker support still use the existing production IndexedDB adapter.
The production entry does not import the fictional SQLite demo.

The retained fictional demo uses a separate dedicated worker. Its React screens
request fixed view models and named mutations without receiving a SQLite
connection or submitting raw SQL. The worker serializes operations and owns
SQLite opening, snapshot persistence, and closing. A timeout or crash invalidates
that connection and rejects pending calls; the client never automatically
replays an uncertain write. If the initial read fails, the demo sign-in
screen offers an explicit retry using a fresh worker. Commit notices are separate from replies and only
invalidate other documents. The demo requires Worker support.

Automated checks from `apps/app`: `npm test`, `npm run build:production`, and
`node scripts/check-demo-worker-ui.mjs` with Playwright Chromium installed.
The browser fixture mounts the isolated demo, verifies worker startup failure
and recovery, persistence without replay after losing a write acknowledgement,
roster, nickname and calendar operations, and rejects SQL module execution on
the UI thread. The production output must not include the demo worker or SQLite
WASM. The existing snapshot migration diagnostic checks cross-document write
conflicts, storage notification fallback, and on-disk snapshot recovery.

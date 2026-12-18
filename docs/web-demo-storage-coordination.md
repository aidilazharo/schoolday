# SD-010: coordinating local demo storage across tabs

A demo mutation records its previous IndexedDB snapshot and asserts that
snapshot inside the serialized write transaction before replacing it. A stale
write fails with a reopen message; it is not replayed. The successful commit
sends an invalidation without account IDs, SQLite bytes or message contents.
When SQLite lives in the demo worker, successful commits are relayed to the
main document to signal other documents. BroadcastChannel is preferred; a
random localStorage revision triggers the fallback. The sender shares its
channel with its own watcher so it does not invalidate itself. A notification offers an explicit reload instead of replacing the
current workspace while a person may be editing. On devices that grant
persistent storage, the demo can request it through a button; when unavailable,
normal storage continues without implying a backup guarantee.

The active live application still uses its own IndexedDB and worker. The demo
storage flags, notification and files are not included in its production bundle.
Android/iOS do not have browser tabs and use their native persistence.

Offline automated browser path: `node scripts/check-demo-snapshot-migration.mjs`
from `apps/app` with Playwright Chromium installed. It exercises migrations,
restart, fallback, stale-write rollback and cross-tab invalidation on both
transports using fictional snapshots.

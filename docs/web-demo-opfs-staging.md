# SD-009: local SQLite snapshot persistence

The legacy fictional demo writes sql.js snapshots to IndexedDB database
`schoolday-sqlite`, store `database`, key `main`. The live app uses separate
IndexedDB stores. This change does not read or write those live stores.

The opt-in staging helper reads (but never changes) the legacy snapshot, runs
caller-provided SQLite validation, and publishes a separate OPFS file only when
the writable stream closes. It verifies the bytes read back, preserves the
IndexedDB source for fallback, and serializes staging among tabs with Web Locks.
It does not overwrite a different staged file or activate staged data as the
canonical database. An unsupported or disallowed OPFS origin stays on legacy
storage; an unexpected I/O failure is not treated as success. OPFS contents
remain origin-private, not a backup.

Automated checks:
- `npm test` exercises real sql.js fixtures, failed write/retry and corrupt readback.
- `node scripts/check-demo-snapshot-migration.mjs` with Playwright Chromium installed
  exercises the real browser's IndexedDB, OPFS and concurrent tabs without a live API.

The demo database checks an existing SQLite snapshot before applying the schema.
It also confirms the legacy users, channels, and memberships tables are present,
so a valid but unrelated SQLite file is not seeded as demo data. The worker can
open the OPFS bytes only when they match the exact IndexedDB revision it just
validated. Missing, newer, stale, or corrupt OPFS bytes cannot supersede that
revision. An unchanged open does not rewrite the IndexedDB snapshot.
Each write compares the previously opened snapshot in the same IndexedDB
transaction that stores the replacement. If another tab committed first, the
write is rejected rather than overwriting the newer data. Once committed, the
current snapshot is mirrored atomically to `schoolday-demo-active-v1.sqlite`
and read back for verification. A stale, absent, or damaged mirror is regenerated
from the validated IndexedDB snapshot; it is never used to overwrite valid data.
IndexedDB disables no existing fallback and holds the complete rollback copy.
A filesystem failure cannot undo or masquerade as failure of an already
committed IndexedDB write. The browser test covers restart, file corruption,
unsupported OPFS, migration and stale-snapshot rollback through the real demo
repository.

This is mirrored OPFS persistence, not an OPFS-only storage cutover. SD-010 still
owns tab-to-tab invalidation and coordinated refresh. Android/iOS use native
storage engines and do not read this browser snapshot format.

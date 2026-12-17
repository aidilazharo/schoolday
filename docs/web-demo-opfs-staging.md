# SD-009: local SQLite snapshot staging (development in progress)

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

Remaining: connect staging to a validated demo open/write lifecycle, decide how
to maintain a single source of truth during fallback and rollback, and test
restart and repair. Do not connect fictional demo data to LiveApp. Android/iOS
ship native storage engines and do not use this browser snapshot format.

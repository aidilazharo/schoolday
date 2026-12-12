# SD-008: live web storage worker (partial)
The production LiveApp now uses a dedicated module worker for schema preparation, public catalogue IndexedDB reads/writes and encrypted outbox operations. Existing DB name, version, object stores, validation and transaction semantics remain unchanged. The worker exposes only fixed typed operations; requests are correlated and rejected on timeout/crash; an uncertain write is never automatically replayed. Browsers without Worker support use the existing direct implementation. Online API behavior is unchanged.

The legacy fictional demo SQLite/sql.js workspace still has synchronous calls. This is not a SQLite OPFS migration, encrypted history implementation or cross-tab SQLite writer solution. SD-008 remains partial pending a complete async SQLite design, integration and acceptance testing. SD-009, SD-010 and dependent tasks remain gated.

Tests: fake worker request correlation, errors, crash and timeout; run npm test and production/root and Pages builds. Verify actual browser worker execution, offline reload, upgrade of an existing DB, pending ciphertext recovery, and concurrent tabs before acceptance.

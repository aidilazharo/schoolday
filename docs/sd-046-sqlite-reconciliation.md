# SD-046: SQLite/PostgreSQL reconciliation fixture

The API already has PostgreSQL runtime routes. That is not evidence that an
existing legacy SQLite database was transferred, verified, or retired.

Database CI compares independently seeded fictional records using the actual
SQLite and PostgreSQL migration sets. It verifies message sequence and
64-bit integer precision, wallet order and ledger associations, and per-user
balances. Swapped order references are detected even when every row count and
balance still matches. It checks order ownership independently on each side,
so equal rows still fail if wallet entries refer to another account’s order.
The fixture never reads a SQLite file, transfers source
rows, opens a production connection, or reports private field values.

The fixture also compares each credit and full reversal against the points
on its legacy order. Increasing both by the same amount leaves the net
balance unchanged but is flagged in the engine with the invalid amounts.
This only checks the old full-reversal ledger, not settlement or partial
refunds from current payment providers.

Both engines also check whether the legacy writer could have produced the
recorded order status. Pending orders must not have a committed payment or
ledger entries; paid orders require a checkout, payment and credit; reversed
orders also require the full reversal and its matching marker. The check
permits a reversal marker with no matching order because the provider event
can arrive before settlement. It reports only the affected engine, not order
details. This is a disposable test, not a live settlement or import check.

The reconciliation check independently verifies message membership in both
engines. It flags a message whose conversation was never accepted or whose
sender is neither participant, even when the same invalid rows appear in both
stores and all foreign keys match. Empty pending conversations are valid.
The failure label names the engine and invariant, not a sender or message.

The local fixture also changes one synthetic field at a time without changing
row counts: an invitation recipient, opaque message bytes, an order payment
reference, and a reversal timestamp. Each mutation reports its affected
relation and any associated invariant failure. Restoring the value must
restore parity. No field
values are emitted in mismatch diagnostics.

The fixture also advances the untouched PostgreSQL message sequence to its
synthetic high-water mark. An ordinary insert then gets the next precise
64-bit ID in both engines, and the appended rows still reconcile. This is not
a production reseed procedure: existing sequence state, concurrent writers,
and rollback need separate review before any live transfer.

The disposable preflight counts missing legacy text primary keys where the
mapped PostgreSQL column is required. It reports only relation, column, and
count. It checks candidate and held-ledger rows, not transient or engine
metadata. The fixture demonstrates that SQLite accepts null conversation IDs
and reversal keys which PostgreSQL rejects; optional fields such as an
invitation recipient are not treated as missing keys.

A future transfer still needs a separately reviewed mapping and dry-run,
reference and content verification, verified cleanup/rollback, and an explicit
policy for secrets, sessions, other transient rows, and PostgreSQL sequences.


## Mapping review boundary

The [schema inventory](../database/contracts/legacy-server-sqlite-postgres.json)
classifies every legacy server relation, including authentication transients,
held payment records, and engine metadata. CI checks migrated catalog metadata
for unclassified legacy relations and changed columns or mapped types. Tables
created only by the PostgreSQL application are outside the legacy transfer
scope; existing target records are never overwritten by this checklist.

Review candidates are not approved imports. SQLite may permit a null value in
some text primary-key declarations where PostgreSQL rejects it. Future
preflight must check real-world integrity under separate authorization, reject
ambiguous identifiers and mismatched ownership, preserve or explicitly retire
64-bit message cursors, and evaluate destination defaults independently. The
fixture reads only catalogs and independently seeded synthetic rows.


The disposable fixture also checks account rows for unchanged names, email
addresses, and opaque stored identity values. Only fabricated fixture
accounts are compared, not PostgreSQL-only accounts created by migrations. Matching rows do not establish that production identity records can
be transferred or that authentication will remain compatible.

## Offline file preflight

`apps/api/src/legacy-sqlite-preflight.mjs` provides a separate, read-only
source-side inspection of an explicitly supplied, checkpointed offline SQLite copy in rollback-journal format. WAL-mode or sidecar-bearing files are refused before opening; the review never changes journal mode. It
checks relation and column inventory, declared types, the exact legacy
migration checksums, SQLite integrity, value type/null anomalies, foreign
keys, message membership and ledger ownership. Checks read one database
snapshot; results contain only static labels and aggregate counts (not
identifiers, credentials, ciphertext, provider references or row values).
Authentication transients and engine metadata are excluded from data counts;
historical ledger rows remain held for review.

`node --test apps/api/tests/legacy-sqlite-preflight.test.mjs` exercises the
real legacy migrations with disposable fictional SQLite files, verifies
byte-for-byte preservation, detects invalid keys, references and schema
drift, and verifies that a clean report never grants import eligibility.
No target PostgreSQL connection, data copy, approved identity mapping,
cutover or rollback from a real migration is provided by this preflight.
The independently seeded PostgreSQL reconciliation fixture remains required.

## Actual isolated file transfer rehearsal

The non-live `rehearseLegacyImport` function in
`apps/api/scripts/rehearse-legacy-import.mjs` now exercises a **real copy**
from a checkpointed fictional SQLite file to an empty, migrated PostgreSQL
database named `schoolday_fixture_legacy_import` on loopback. It is a
fixture-only API with no deployment command and no production integration.
It requires the explicit local-test setting and rejects non-fictional
identity/provider inputs, schema drift, nonempty destination data, invalid
message membership, and incorrect historical ledger amounts or status.

The explicit mapping copies six synthetic relations while excluding
authentication challenges, sessions, rate-limit buckets and both engines'
migration bookkeeping. Target-only welcome points, adult eligibility and
institution membership are explicitly zero/false/null; the migration-owned
demo row is preserved. Held payment history is copied only inside this
disposable fixture to test preservation, **not approved or restored credit**.
Each insert is parameterized, dependency-ordered and performed on a single
locked PostgreSQL transaction. Every mapped field is reconciled before
commit, not merely row counts or balances. The exact 64-bit SQLite
`sqlite_sequence` high-water mark, including deleted messages, is preserved
using a transactional identity restart rather than nontransactional
`setval`. By default the entire rehearsal rolls back, including the
destination sequence. Explicit commit is available only in the same fictional
fixture for independent readback and retry testing. The original SQLite file
remains byte-identical.

Database CI creates a separate disposable fixture and exercises both paths.
Its integration tests inject a late SQL constraint failure and silent
target content corruption; both must roll back data and sequence changes.
They also reject source drift and target schema drift, nonlocal targets and
nonempty retry destinations. Existing independent parity, concurrency and
backup/restore tests remain required. No actual legacy account, payment
provider, production database, import authorization or cutover has changed.
A real transfer requires separately reviewed identity compatibility,
retention, historical payment disposition and backup/restore approval.

The rehearsal now also creates two actual PostgreSQL custom-format archives
using matching-major `pg_dump`: one before transfer and one after committing
the synthetic import. `pg_restore --single-transaction --exit-on-error`
restores each into a newly created, independent loopback fixture database.
The pre-transfer archive proves recovery to the migrated baseline; the
post-transfer archive proves the complete synthetic migration can be recovered.
An independent inventory compares SHA-256 digests and row counts for **every**
public table, along with every sequence's exact last value and called flag.
The first restored message receives the correct 64-bit cursor without reseeding.
Both restores retain migration checksums and are idempotent; duplicate credits
and orphan messages are rejected. Deliberately truncating the second archive
must leave a third disposable target empty. All auxiliary databases are
removed after their connections close. The source SQLite file and committed
test database remain unchanged by the backup/restore check.

These archives contain fictional fixtures only and remain in test-process
memory. CI invokes the matching PostgreSQL tools in its isolated service
container; a local run uses matching-major PostgreSQL client binaries. No
production archive, cutover, restore, retention policy or user data is touched.

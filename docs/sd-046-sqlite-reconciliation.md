# SD-046: SQLite/PostgreSQL reconciliation fixture

The API already has PostgreSQL runtime routes. That is not evidence that an
existing legacy SQLite database was transferred, verified, or retired.

Database CI compares independently seeded fictional records using the actual
SQLite and PostgreSQL migration sets. It verifies message sequence and
64-bit integer precision, wallet order and ledger associations, and per-user
balances. Swapped order references are detected even when every row count and
balance still matches. The fixture never reads a SQLite file, transfers source
rows, opens a production connection, or reports private field values.

A future transfer still needs a separately reviewed mapping and dry-run,
reference and content verification, verified cleanup/rollback, and an explicit
policy for secrets, sessions, other transient rows, and PostgreSQL sequences.

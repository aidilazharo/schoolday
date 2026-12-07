# Database schema management

## Current architecture
- Live API: existing SQLite remains authoritative for accounts, messages and test payments. Its schema now runs through numbered, transactional SQL migrations with SHA-256 checksums. Existing known-schema installations are adopted using the original CREATE IF NOT EXISTS definitions without deleting rows. Back up before upgrading; unexpected foreign-key violations or modified migration checksums stop startup.
- PostgreSQL: database/postgresql/schema.ts provides the Drizzle model, with a matching initial SQL baseline in migrations/. The PostgreSQL runtime adapter and SQLite-to-PostgreSQL data transfer are NOT implemented. Creating the target schema does not migrate existing data or switch the API. Keep production on SQLite until the adapter, reconciliation and rollback are verified.
- iOS and Android: new separate schoolday-live.sqlite stores use existing SQLite3 and SQLiteOpenHelper, with explicit transactional numbered migrations. Web uses versioned IndexedDB schoolday-live. Existing prototype databases remain untouched and sample users are not activated. Only local metadata and public content cache tables are currently provisioned; no persistent sessions, message keys, NRICs or authoritative balances are added. Offline synchronization is pending. We intentionally retain the current lightweight database libraries rather than introduce Room/GRDB/Dexie and risk rewriting existing databases during this pilot.
- Migration errors in a local cache display a warning and do not block online messaging. No destructive fallback on downgrade.

## Normal schema edit
1. Append a numbered additive migration to database/contracts/local-store.json for client changes; increment schemaVersion. Do not edit applied steps. Run python3 scripts/generate-database-schema.py and commit all three generated sources. For IndexedDB add new stores via the contract; changes to existing store contents or indexes require explicit platform migration code and tests.
2. For server SQLite append a numbered SQL migration and register it in apps/messaging/migrate.mjs. Never edit applied migration files.
3. For PostgreSQL update database/postgresql/schema.ts and add a reviewed, numbered SQL migration. Use Drizzle Studio for inspection, not direct production schema changes. SQL files are the applied migration source; Drizzle Kit's automatic generator/journal is not wired to this baseline. Do not use drizzle-kit push against production.
4. Run the Database migration checks workflow. The normal native and hourly publication builds check generated client definitions; CI verifies SQLite upgrade paths, a disposable PostgreSQL baseline, and duplicate wallet credit constraints. For production PostgreSQL schema changes require explicit reviewed approval and backup, with a verified TLS connection and restricted migration role. Never run against the live database as a consequence of every hourly check.

## Prepare the target DigitalOcean database
Create a separate staging database first. Securely configure DATABASE_URL with verified TLS and the DigitalOcean CA as required. From a trusted server with psql:
```bash
export SCHOOLDAY_ALLOW_DATABASE_MIGRATION=yes
bash scripts/database-migrate.sh
unset SCHOOLDAY_ALLOW_DATABASE_MIGRATION
```
The runner uses an advisory lock, checksums and transaction per migration. It does not import data. For Drizzle Studio run npm install then npm run studio inside database/postgresql with restricted access to a staging/read-only database. No credentials in GitHub, app builds or logs. Never expose the Studio interface publicly.

## Publishing and outstanding work
Hourly source-change gates include the shared local schema contract. Local migration startup runs after app installation. Existing API Docker deployment remains manual; the SQLite schema upgrades on its next start. The managed PostgreSQL data migration, native instrumentation/browser upgrade tests, full offline synchronization and staged API cutover remain pending. Never authorize monetary actions using cached data.

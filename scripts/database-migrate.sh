#!/usr/bin/env bash
# Explicitly opt in to migrations; no automatic production cutover.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../database/postgresql"
: "${DATABASE_URL:?Provide the target PostgreSQL connection securely}"
[[ "${SCHOOLDAY_ALLOW_DATABASE_MIGRATION:-}" == yes ]] || { echo 'Migration approval required'; exit 1; }
# psql uses TLS according to the connection URL. Do not pass secrets as CLI arguments.
export PGDATABASE="$DATABASE_URL"
for file in migrations/*.sql; do
  id=$(basename "$file")
  [[ "$id" =~ ^[0-9]{3}-[a-z0-9-]+\.sql$ ]] || exit 1
  sum=$(sha256sum "$file" | cut -d' ' -f1)
  # Serialise concurrent migration attempts. Checksum mismatch aborts before any schema change.
  {
    printf '%s\n' 'BEGIN;' "SELECT pg_advisory_xact_lock(723914202);" 'CREATE TABLE IF NOT EXISTS schema_migrations(id text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now());'
    printf 'DO $guard$ BEGIN IF EXISTS(SELECT 1 FROM schema_migrations WHERE id=\x27%s\x27 AND checksum<>\x27%s\x27) THEN RAISE EXCEPTION \x27Migration checksum mismatch\x27; END IF; END $guard$;\n' "$id" "$sum"
    printf "SELECT NOT EXISTS(SELECT 1 FROM schema_migrations WHERE id='%s') AS pending \\gset\n" "$id"
    printf '%s\n' '\if :pending'
    cat "$file"
    printf "\nINSERT INTO schema_migrations(id,checksum) VALUES('%s','%s');\n" "$id" "$sum"
    printf '%s\n' '\endif' 'COMMIT;'
  } | psql -X -v ON_ERROR_STOP=1
done

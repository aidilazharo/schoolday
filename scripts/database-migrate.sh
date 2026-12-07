#!/usr/bin/env bash
# Explicitly opt in; no automatic production cutover.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
: "${DATABASE_URL:?Provide the target PostgreSQL connection securely}"
[[ "${SCHOOLDAY_ALLOW_DATABASE_MIGRATION:-}" == yes ]] || { echo 'Migration approval required'; exit 1; }
diff -r "$ROOT/database/postgresql/migrations" "$ROOT/apps/api/migrations"
cd "$ROOT/apps/api"
exec node scripts/migrate-postgres.mjs

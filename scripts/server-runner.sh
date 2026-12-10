#!/usr/bin/env bash
# Start the local Schoolday web client; let the caller supervise this process.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
WEB="$ROOT/apps/app"
MODE="${1:-${SCHOOLDAY_MODE:-release-check}}"
HOST="${SCHOOLDAY_HOST:-127.0.0.1}"
PORT="${SCHOOLDAY_PORT:-4173}"
fail() { printf 'Schoolday: %s\n' "$*" >&2; exit 1; }
db_manager() {
  command -v node >/dev/null || fail 'Node.js is required'
  [[ -f "$ROOT/apps/api/node_modules/pg/package.json" || -f "$ROOT/node_modules/pg/package.json" ]] || fail 'Install API dependencies first: cd apps/api && npm install --omit=dev --no-package-lock --no-audit --no-fund (until a synchronized lockfile is committed)'
  node "$ROOT/apps/api/scripts/production-db.mjs" "$1"
}
case "$MODE" in
  -h|--help) echo 'Usage: server-runner.sh [release-check|release-status|release-recover|cloud-check|api-check|auth-check|email-smoke|db-check|db-migrate|db-permissions|db-verify|db-auto|db-release|db-rollout|deployment-check|deployment-fix|store-listings|release|release-ios|release-web|deploy-domains|dev|pilot] (SCHOOLDAY_HOST, SCHOOLDAY_PORT)'; exit 0 ;;
  cloud-check)
    db_rc=0
    if [[ -n "${SCHOOLDAY_MIGRATION_DATABASE_URL:-}" || -e /etc/schoolday/migration.env ]]; then
      db_manager auto || db_rc=$?
    fi
    cloud_rc=0
    python3 "$ROOT/scripts/check-digitalocean.py" || cloud_rc=$?
    printf 'Schoolday runner summary: database=%s cloud=%s\n' "$db_rc" "$cloud_rc"
    (( db_rc == 0 && cloud_rc == 0 )); exit $? ;;
  db-check) db_manager check; exit $? ;;
  db-migrate) db_manager migrate; exit $? ;;
  db-permissions) db_manager permissions; exit $? ;;
  db-verify) db_manager verify; exit $? ;;
  db-auto) db_manager auto; exit $? ;;
  db-release) exec python3 "$ROOT/scripts/deploy-migrated.py" ;;
  db-rollout) db_manager auto; exec python3 "$ROOT/scripts/deploy-migrated.py" ;;
  api-check) exec python3 "$ROOT/scripts/check-digitalocean.py" --api-only ;;
  auth-check) exec python3 "$ROOT/scripts/check-auth-health.py" ;;
  email-smoke) cd "$ROOT/apps/api"; exec npm run email:smoke ;;
  deployment-check) exec python3 "$ROOT/scripts/reconcile-digitalocean.py" ;;
  deployment-fix) exec python3 "$ROOT/scripts/reconcile-digitalocean.py" --repair ;;
  release-status)
    printf 'Schoolday checkout: %s · %s\n' "$(git -C "$ROOT" branch --show-current)" "$(git -C "$ROOT" rev-parse --short HEAD)"
    if [[ -n "$(git -C "$ROOT" status --porcelain --untracked-files=normal)" ]]; then
      echo 'Schoolday checkout: local changes present; synchronization may be blocked'
    fi
    exec python3 "$ROOT/scripts/check-production-schema.py" ;;
  release-recover)
    # No approval or backup attestation is manufactured. The existing manager
    # verifies the reviewed manifest and requires the operator's configuration.
    db_manager auto
    python3 "$ROOT/scripts/deploy-migrated.py"
    if python3 "$ROOT/scripts/check-production-schema.py"; then
      exec bash "$ROOT/scripts/check-publishing.sh" all
    fi
    echo 'Schoolday release: API deployment/schema not ready; retry recovery after deployment finishes.'
    exit 1 ;;
  release-check)
    auth_rc=0; python3 "$ROOT/scripts/check-auth-health.py" || auth_rc=$?
    release_rc=0; bash "$ROOT/scripts/check-publishing.sh" all || release_rc=$?
    printf 'Schoolday runner summary: auth=%s publishing=%s\n' "$auth_rc" "$release_rc"
    (( auth_rc == 0 && release_rc == 0 )); exit $? ;;
  store-listings) exec bash "$ROOT/scripts/check-publishing.sh" mobile ;;
  release) exec bash "$ROOT/scripts/check-publishing.sh" android ;;
  release-ios) exec bash "$ROOT/scripts/check-publishing.sh" ios ;;
  release-web) exec bash "$ROOT/scripts/check-publishing.sh" web ;;
  deploy-domains) exec bash "$ROOT/scripts/deploy-domain-web.sh" ;;

  dev|pilot) ;;
  *) fail 'Expected release-check, release-status, release-recover, cloud-check, api-check, auth-check, email-smoke, db-check, db-migrate, db-permissions, db-verify, db-auto, db-release, db-rollout, deployment-check, deployment-fix, store-listings, release, release-ios, release-web, deploy-domains, dev or pilot mode' ;;
esac
[[ "$PORT" =~ ^[0-9]{1,5}$ ]] && (( 10#$PORT >= 1 && 10#$PORT <= 65535 )) || fail 'Invalid port'
for tool in node npm python3; do command -v "$tool" >/dev/null || fail "$tool is required"; done
node -e 'if (Number(process.versions.node.split(".")[0]) < 22) process.exit(1)' || fail 'Node.js 22 or newer is required'
[[ -f "$WEB/package.json" && -f "$ROOT/scripts/generate-logos.py" ]] || fail 'Incomplete Schoolday checkout'
if [[ "$HOST" != 127.0.0.1 && "$HOST" != localhost && "$HOST" != ::1 ]]; then
  printf 'Warning: non-loopback binding exposes a fictional-data-only development app.\n' >&2
fi
# Generated sources are ignored; keep the Python environment in an ignored directory.
VENV="$ROOT/node_modules/.schoolday-logos"
[[ -x "$VENV/bin/python" ]] || python3 -m venv "$VENV"
"$VENV/bin/python" -m pip install --disable-pip-version-check -r "$ROOT/scripts/logo-requirements.txt"
"$VENV/bin/python" "$ROOT/scripts/generate-logos.py"
cd "$WEB"
if [[ -f package-lock.json ]]; then
  npm ci --no-audit --no-fund --include=dev
else
  npm install --no-package-lock --no-audit --no-fund --include=dev
fi
if [[ "$MODE" == pilot ]]; then
  npm test
  npm run build:pilot
  printf 'Schoolday pilot: http://%s:%s/\n' "$HOST" "$PORT"
  exec node node_modules/vite/bin/vite.js preview --mode pilot --host "$HOST" --port "$PORT" --strictPort
fi
printf 'Schoolday development: http://%s:%s/schoolday/\n' "$HOST" "$PORT"
exec node node_modules/vite/bin/vite.js --host "$HOST" --port "$PORT" --strictPort

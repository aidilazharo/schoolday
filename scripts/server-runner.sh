#!/usr/bin/env bash
# Start the local Schoolday web client; let the caller supervise this process.
set -euo pipefail
ROOT="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
WEB="$ROOT/apps/web"
MODE="${1:-${SCHOOLDAY_MODE:-dev}}"
HOST="${SCHOOLDAY_HOST:-127.0.0.1}"
PORT="${SCHOOLDAY_PORT:-4173}"
fail() { printf 'Schoolday: %s\n' "$*" >&2; exit 1; }
case "$MODE" in
  -h|--help) echo 'Usage: server-runner.sh [dev|pilot|release|release-ios] (SCHOOLDAY_HOST, SCHOOLDAY_PORT)'; exit 0 ;;
  release|release-ios)
    workflow=publish-android.yml
    [[ "$MODE" != release-ios ]] || workflow=publish-ios.yml
    command -v gh >/dev/null || fail 'GitHub CLI is required'
    repo=aidilazharo/schoolday
    sha=$(git -C "$ROOT" rev-parse HEAD)
    remote=$(gh api "repos/$repo/git/ref/heads/main" --jq .object.sha)
    [[ "$sha" == "$remote" ]] || fail 'Sync main before requesting release'
    runs=$(gh api "repos/$repo/actions/workflows/$workflow/runs?head_sha=$sha&per_page=1" --jq '.workflow_runs | length')
    if [[ "$runs" != 0 ]]; then
      echo "$workflow workflow already exists for $sha; inspect Actions for status or retry."
      exit 0
    fi
    gh workflow run "$workflow" --repo "$repo" --ref main
    exit 0 ;;

  dev|pilot) ;;
  *) fail 'Expected dev, pilot, release or release-ios mode' ;;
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

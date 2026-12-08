#!/usr/bin/env bash
# Finite watchdog: only requests a check, never starts a web server.
set -euo pipefail
command -v gh >/dev/null
command -v python3 >/dev/null
command -v flock >/dev/null
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
repo=aidilazharo/schoolday
state=$(git -C "$root" rev-parse --absolute-git-dir)
exec 8>"$state/schoolday-release-check.lock"
flock -n 8 || { echo 'Another Schoolday release check is active'; exit 0; }
printf 'Schoolday release watchdog: server time %s\n' "$(date '+%F %T %Z %z')"
case "${1:-all}" in
  all) workflows=(deploy-web.yml publish-android.yml publish-ios.yml);;
  mobile) workflows=(publish-android.yml publish-ios.yml);;
  web) workflows=(deploy-web.yml);;
  android) workflows=(publish-android.yml);;
  ios) workflows=(publish-ios.yml);;
  *) exit 2;;
esac
rc=0
for workflow in "${workflows[@]}"; do
  if ! runs=$(gh run list --repo "$repo" --workflow "$workflow" --branch main --limit 50 --json status,createdAt,databaseId); then
    echo "$workflow: unable to query Actions; not dispatching" >&2; rc=1; continue
  fi
  now=$(date +%s)
  receipt="$state/schoolday-$workflow.last-dispatch"
  last_dispatch=0
  if [[ -f "$receipt" ]]; then read -r last_dispatch < "$receipt" || last_dispatch=0; fi
  [[ "$last_dispatch" =~ ^[0-9]+$ ]] || last_dispatch=0
  if ! decision=$(python3 -c '
import json,sys,datetime
now,last=map(int,sys.argv[1:])
runs=json.load(sys.stdin)
if not isinstance(runs,list): raise ValueError("invalid workflow response")
if any(r["status"]!="completed" for r in runs):
    print("active")
else:
    recent=max([last]+[int(datetime.datetime.fromisoformat(r["createdAt"].replace("Z","+00:00")).timestamp()) for r in runs])
    print("due" if now-recent>3600 else "recent")
' "$now" "$last_dispatch" <<< "$runs"); then rc=1; continue; fi
  case "$decision" in
    active) echo "$workflow: active run exists; skipped";;
    recent) echo "$workflow: checked within 60 minutes; skipped";;
    due)
      if gh workflow run "$workflow" --repo "$repo" --ref main; then
        printf '%s\n' "$now" > "$receipt"
        echo "$workflow: overdue check dispatched"
      else rc=1; fi;;
    *) rc=1;;
  esac
done
if [[ -f /srv/schoolday/.deploy-enabled && ("${1:-all}" == all || "${1:-all}" == web) ]]; then
    bash "$root/scripts/deploy-domain-web.sh" || rc=1
fi
exit "$rc"

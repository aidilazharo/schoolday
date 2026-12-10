#!/usr/bin/env bash
# Manual Schoolday release watchdog; shares dispatch state and lock with the
# independent central runner. Optional domain deployment is separate.
set -euo pipefail
umask 077
export GH_PROMPT_DISABLED=1
for tool in gh python3 flock timeout date stat mkdir mktemp mv; do command -v "$tool" >/dev/null || { echo "Missing command: $tool" >&2; exit 1; }; done
repo=aidilazharo/schoolday
state="$HOME/.schoolday-publishing"
[[ ! -L "$state" ]] || { echo 'Unsafe publishing state directory' >&2; exit 1; }
mkdir -m 700 -p -- "$state"
[[ -d "$state" && -O "$state" && "$(stat -c %a "$state")" == 700 ]] || { echo 'Unsafe publishing state permissions' >&2; exit 1; }
lock="$state/release-check.lock"
[[ ! -L "$lock" && ( ! -e "$lock" || ( -f "$lock" && -O "$lock" ) ) ]] || exit 1
exec 8>>"$lock"
flock -n 8 || { echo 'Another Schoolday publishing check is active; skipped'; exit 0; }
printf 'Schoolday independent publishing watchdog: server time %s\n' "$(date '+%F %T %Z %z')"
case "${1:-all}" in
  all) workflows=(deploy-web.yml publish-android.yml publish-ios.yml);;
  mobile) workflows=(publish-android.yml publish-ios.yml);;
  web) workflows=(deploy-web.yml);;
  android) workflows=(publish-android.yml);;
  ios) workflows=(publish-ios.yml);;
  *) exit 2;;
esac
safe_state(){ [[ ! -L "$1" && ( ! -e "$1" || ( -f "$1" && -O "$1" ) ) ]]; }
write_stamp(){
  local file="$1" value="$2" tmp
  tmp=$(mktemp "$state/.stamp.XXXXXXXX") || return 1
  if ! printf '%s\n' "$value" > "$tmp" || ! mv -fT -- "$tmp" "$file"; then rm -f -- "$tmp"; return 1; fi
}
read_stamp(){
  local v=0
  if [[ -f "$1" ]]; then read -r v < "$1" || return 1; fi
  [[ "$v" =~ ^[0-9]{1,12}$ ]] || return 1
  printf '%s\n' "$v"
}
rc=0
for workflow in "${workflows[@]}"; do
  receipt="$state/$workflow.last-dispatch"
  attempt="$state/$workflow.last-attempt"
  if ! safe_state "$receipt" || ! safe_state "$attempt"; then echo "$workflow: unsafe receipt; deferred" >&2; rc=1; continue; fi
  if ! last=$(read_stamp "$receipt") || ! tried=$(read_stamp "$attempt"); then echo "$workflow: invalid receipt; deferred" >&2; rc=1; continue; fi
  if ! runs=$(timeout --kill-after=5s 25s gh run list --repo "$repo" --workflow "$workflow" --branch main --limit 50 --json status,createdAt,databaseId,conclusion,headSha); then
    echo "$workflow: unable to query Actions; not dispatching" >&2; rc=1; continue
  fi
  echo "$workflow: latest five main-branch runs (newest first)"
  # Report actual workflow and upload job states, not just the overall conclusion.
  # Allowlist displayed fields; never print raw job logs or store credentials.
  if latest_id=$(python3 -c '
import json,re,sys
rows=json.load(sys.stdin)
if not isinstance(rows,list): raise ValueError("invalid run list")
def safe(v,pattern):
    return v if isinstance(v,str) and re.fullmatch(pattern,v) else "unknown"
for r in rows[:5]:
    if not isinstance(r,dict): continue
    i=r.get("databaseId")
    if type(i) is not int or i<=0: continue
    print(f"  run {i}: "+safe(r.get("status"),r"[a-z_]{1,30}")+" / "+safe(r.get("conclusion"),r"[a-z_]{1,30}")+" · "+safe(r.get("createdAt"),r"[0-9TZ:+.\\-]{1,40}")+" · source "+safe(r.get("headSha"),r"[a-f0-9]{40}")[:12],file=sys.stderr)
latest=rows[0].get("databaseId") if rows and isinstance(rows[0],dict) else None
if type(latest) is int and latest>0: print(latest)
' <<< "$runs"); then
    if [[ "$latest_id" =~ ^[1-9][0-9]{0,19}$ ]]; then
      if jobs=$(timeout --kill-after=2s 8s gh run view "$latest_id" --repo "$repo" --json jobs); then
        python3 -c '
import json,re,sys
data=json.load(sys.stdin)
jobs=data.get("jobs")
if not isinstance(jobs,list): raise ValueError("invalid jobs")
allowed={"check","build","publish","deploy","store-listing","report"}
states={"queued","in_progress","completed","waiting","requested","pending","action_required"}
results={"success","failure","skipped","cancelled","timed_out","action_required","neutral","stale","startup_failure"}
for j in jobs:
    if not isinstance(j,dict) or j.get("name") not in allowed: continue
    status=j.get("status"); conclusion=j.get("conclusion")
    print("  "+j["name"]+": "+(status if status in states else "unknown")+" / "+(conclusion if conclusion in results else "pending"))
' <<< "$jobs" || echo "$workflow: job status unavailable"
      else
        echo "$workflow: job status unavailable; no publication assumed"
      fi
    else
      echo "$workflow: no identifiable recent workflow run"
    fi
  else
    echo "$workflow: invalid release history; not dispatching" >&2; rc=1; continue
  fi
  now=$(date +%s)
  if ! decision=$(python3 -c '
import datetime,json,sys
now,last,tried=map(int,sys.argv[1:])
runs=json.load(sys.stdin)
if not isinstance(runs,list): raise ValueError("invalid workflow response")
allowed={"completed","queued","in_progress","waiting","requested","pending","action_required"}
if any(not isinstance(r,dict) or r.get("status") not in allowed for r in runs): raise ValueError("invalid run status")
if any(r["status"]!="completed" for r in runs):
    print("active")
else:
    recent=max([last]+[int(datetime.datetime.fromisoformat(r["createdAt"].replace("Z","+00:00")).timestamp()) for r in runs])
    if now-recent<3600: print("recent")
    elif tried and now-tried<300: print("retry-wait")
    else: print("due")
' "$now" "$last" "$tried" <<< "$runs"); then echo "$workflow: invalid Actions response; deferred" >&2; rc=1; continue; fi
  case "$decision" in
    active) echo "$workflow: queued or running; skipped";;
    recent) echo "$workflow: checked within 60 minutes; skipped";;
    retry-wait) echo "$workflow: recent dispatch attempt; awaiting inventory refresh";;
    due)
      # Record before dispatch: an ambiguous transport error must not trigger
      # immediate duplicate requests. Successful requests also get an hourly receipt.
      if ! write_stamp "$attempt" "$now"; then rc=1; continue; fi
      if timeout --kill-after=5s 25s gh workflow run "$workflow" --repo "$repo" --ref main; then
        if ! write_stamp "$receipt" "$now"; then rc=1; continue; fi
        echo "$workflow: overdue check dispatched"
      else
        echo "$workflow: dispatch failed or unconfirmed; retry on a later check" >&2; rc=1
      fi;;
    *) rc=1;;
  esac
done
# Optional local domain deployment uses the synchronized Schoolday checkout.
# Release the publishing lock first; the deployment has its own lock.
flock -u 8
exec 8>&-
if [[ -f /srv/schoolday/.deploy-enabled && ("${1:-all}" == all || "${1:-all}" == web) ]]; then
    root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
    bash "$root/scripts/deploy-domain-web.sh" || rc=1
fi
exit "$rc"

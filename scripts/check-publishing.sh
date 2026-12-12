#!/usr/bin/env bash
# Read-only Schoolday release status; no scheduled workflow dispatch.
# Explicit manual retries belong in GitHub Actions.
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
rc=0
for workflow in "${workflows[@]}"; do
  if ! runs=$(timeout --kill-after=5s 25s gh run list --repo "$repo" --workflow "$workflow" --branch main --limit 50 --json status,createdAt,databaseId,conclusion,headSha); then
    echo "$workflow: unable to query Actions; status unavailable" >&2; rc=1; continue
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
    echo "$workflow: invalid release history; status unavailable" >&2; rc=1; continue
  fi
  echo "$workflow: status only; publishing is triggered by main pushes or explicit GitHub Actions dispatch"
done
exit "$rc"

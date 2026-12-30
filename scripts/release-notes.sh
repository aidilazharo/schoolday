#!/usr/bin/env bash
# Public release notes only: never emit raw Git subjects, paths or issue contents.
set -u
platform="${1:-web}"
case "$platform" in web|android|ios) ;; *) exit 2;; esac
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$root" || exit 0
head=$(git rev-parse HEAD 2>/dev/null) || exit 0
previous=""
markers=$(git for-each-ref --format='%(objectname)' "refs/tags/schoolday-published/$platform/" 2>/dev/null) || exit 0
# Only use a published first-parent ancestor strictly before this build.
while IFS= read -r sha; do
  if [[ "$sha" != "$head" && -n "$sha" ]] && printf '%s\n' "$markers" | grep -Fxq "$sha"; then
    previous="$sha"
    break
  fi
done < <(git rev-list --first-parent HEAD 2>/dev/null)
limited=0
if [[ -z "$previous" ]]; then
  previous=$(git rev-parse HEAD^ 2>/dev/null) || exit 0
  limited=1
fi
changed=$(git diff --name-only "$previous" "$head" 2>/dev/null) || exit 0
{
  # Only recognized task tokens and static, reviewed public descriptions
  # leave Git history. Tracker-only and other platform-only commits do not
  # constitute an installed feature change. Descriptions indicate progress,
  # not that a task is complete or enabled.
  if [[ -r scripts/public-task-release-notes.tsv ]]; then
    case "$platform" in
      web) task_paths=(apps/app apps/web) ;;
      android) task_paths=(apps/android) ;;
      ios) task_paths=(apps/ios) ;;
    esac
    task_paths+=(apps/api shared database/contracts scripts .github/workflows)
    while IFS=$'\t' read -r sha subject; do
      [[ "$sha" =~ ^[a-f0-9]{40}$ ]] || continue
      # Use the actual first-parent diff, never a receipt or tracker label.
      if git diff --quiet "$sha^" "$sha" -- "${task_paths[@]}" 2>/dev/null; then
        continue
      else
        [[ "$?" == 1 ]] || continue
      fi
      while IFS= read -r id; do
        awk -F '\t' -v id="$id" '$1==id && NF==2 && length($2)>0 && length($2)<=180 && $2 !~ /[[:cntrl:]]/ {print id ": " $2}' scripts/public-task-release-notes.tsv
      done < <(printf '%s\n' "$subject" | awk '{gsub(/[^A-Za-z0-9_-]/," "); for(i=1;i<=NF;i++) if($i ~ /^SD-[0-9][0-9][0-9]$/) print $i}')
    done < <(git log --first-parent --format='%H%x09%s' "$previous..$head" 2>/dev/null)
  fi
  # Maintainers explicitly author these public notes; unmarked commit text stays private.
  git log --first-parent --format=%B "$previous..$head" 2>/dev/null | awk '/^Release-note: /{sub(/^Release-note: /,"");if(length($0)>0 && length($0)<=240 && $0 !~ /[[:cntrl:]]/) print}'
  if printf '%s\n' "$changed" | grep -Eq '^apps/(app|android|ios)/'; then echo 'App interface and usability improvements.'; fi
  if printf '%s\n' "$changed" | grep -Eq '^apps/api/'; then echo 'Account or server integration updates (availability depends on the deployed service).'; fi
  if printf '%s\n' "$changed" | grep -Eq '^scripts/|^\.github/workflows/'; then echo 'Build and release reliability improvements.'; fi
  if [[ "$limited" == 1 ]]; then echo 'Previous publication history is unavailable; notes cover the latest source change only.'; fi
} | awk 'NF && !seen[$0]++' | head -n 60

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
  # Maintainers explicitly author these public notes; unmarked commit text stays private.
  git log --first-parent --format=%B "$previous..$head" 2>/dev/null | awk '/^Release-note: /{sub(/^Release-note: /,"");if(length($0)>0 && length($0)<=240 && $0 !~ /[[:cntrl:]]/) print}'
  if printf '%s\n' "$changed" | grep -Eq '^apps/(app|android|ios)/'; then echo 'App interface and usability improvements.'; fi
  if printf '%s\n' "$changed" | grep -Eq '^apps/api/'; then echo 'Account or server integration updates (availability depends on the deployed service).'; fi
  if printf '%s\n' "$changed" | grep -Eq '^scripts/|^\.github/workflows/'; then echo 'Build and release reliability improvements.'; fi
  if [[ "$limited" == 1 ]]; then echo 'Previous publication history is unavailable; notes cover the latest source change only.'; fi
} | awk 'NF && !seen[$0]++' | head -n 60

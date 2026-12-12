#!/usr/bin/env bash
set -euo pipefail
# Each channel advances only after its successful publication marker is created.
# Legacy SHA-only markers used the first-parent commit count; preserve their floor.
platform="${1:-web}"
case "$platform" in web|android|ios) ;; *) echo 'Invalid release platform' >&2; exit 2;; esac
base="${2:-d99a6aafc6a71a00fee199893964148ea863985c}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
head=$(git -C "$root" rev-parse HEAD)
git -C "$root" merge-base --is-ancestor "$base" "$head"
prefix="refs/tags/schoolday-published/$platform/"
last=0
current=0
markers=$(git -C "$root" for-each-ref --format='%(refname) %(objectname)' "$prefix")
while read -r ref sha; do
  [[ -n "$ref" ]] || continue
  suffix=${ref#"$prefix"}
  if [[ "$suffix" =~ ^v0\.0\.([1-9][0-9]*)/([a-f0-9]{40})$ ]]; then
    number=${BASH_REMATCH[1]}
    [[ "${BASH_REMATCH[2]}" == "$sha" ]] || { echo 'Invalid publication marker' >&2; exit 1; }
  elif [[ "$suffix" =~ ^[a-f0-9]{40}$ && "$suffix" == "$sha" ]]; then
    git -C "$root" merge-base --is-ancestor "$base" "$sha"
    number=$(git -C "$root" rev-list --first-parent --count "$base..$sha")
  else
    echo 'Invalid publication marker' >&2; exit 1
  fi
  [[ "$number" =~ ^[1-9][0-9]{0,9}$ ]] && (( number <= 2100000000 )) || exit 1
  # Fail closed if a stale checkout tries to allocate a number already published later.
  git -C "$root" merge-base --is-ancestor "$sha" "$head" || { echo 'Publication marker not in current source history' >&2; exit 1; }
  if (( number > last )); then last=$number; fi
  if [[ "$sha" == "$head" ]]; then
    if (( current != 0 && current != number )); then echo 'Conflicting publication versions' >&2; exit 1; fi
    current=$number
  fi
done <<< "$markers"
if (( current > 0 )); then
  (( current == last )) || { echo 'Stale publication version' >&2; exit 1; }
  next=$current
else
  next=$((last+1))
fi
(( next <= 2100000000 )) || exit 1
printf '0.0.%s\n' "$next"

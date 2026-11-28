#!/usr/bin/env bash
set -euo pipefail
# Fixed parent of the first numbered release. Use the full main history in CI.
base=d99a6aafc6a71a00fee199893964148ea863985c
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
git -C "$root" merge-base --is-ancestor "$base" HEAD || { echo "Release version requires main history after $base" >&2; exit 1; }
count="$(git -C "$root" rev-list --first-parent --count "$base..HEAD")"
[[ "$count" =~ ^[1-9][0-9]*$ ]] || { echo "No numbered release at this revision" >&2; exit 1; }
printf '0.0.%s\n' "$count"

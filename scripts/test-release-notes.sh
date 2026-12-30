#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
cd "$fixture"
git init -q
git config user.name fixture
git config user.email fixture@example.invalid
mkdir -p scripts apps/app apps/android apps/ios .memory
cp "$root/scripts/release-notes.sh" scripts/
if [[ -f "$root/scripts/public-task-release-notes.tsv" ]]; then cp "$root/scripts/public-task-release-notes.tsv" scripts/; fi
echo base > apps/app/example
git add . && git commit -qm "Base"
git tag schoolday-published/web/v0.0.1/base
git tag schoolday-published/android/v0.0.1/base
git tag schoolday-published/ios/v0.0.1/base
echo scope > apps/app/example
git add . && git commit -qm "SD-011 private raw subject must never appear"
echo android > apps/android/example
git add . && git commit -qm "Implement SD-048 with PRIVATE_INTERNAL_TEXT"
echo ios > apps/ios/example
git add . && git commit -qm "SD-049 iOS changes"
echo receipt > .memory/example
git add . && git commit -qm "Review SD-006 private tracker"
echo other > apps/app/example
git add . && git commit -qm "Unrecognized SD-999 and SD-0111"
echo more >> apps/app/example
git add . && git commit -qm "SD-011 duplicate"
web=$(bash scripts/release-notes.sh web)
android=$(bash scripts/release-notes.sh android)
ios=$(bash scripts/release-notes.sh ios)
grep -Fxq "SD-011: Encrypted local storage and key handling improvements." <<<"$web"
grep -Fxq "SD-048: Android navigation and accessibility improvements." <<<"$android"
grep -Fxq "SD-049: iOS navigation and accessibility improvements." <<<"$ios"
[[ $(grep -c '^SD-011:' <<<"$web") == 1 ]]
! grep -Eq 'SD-006|SD-999|SD-0111|SD-048|SD-049|PRIVATE|raw subject|private tracker' <<<"$web"
! grep -Eq 'SD-011|SD-049|SD-006|PRIVATE' <<<"$android"
! grep -Eq 'SD-011|SD-048|SD-006|PRIVATE' <<<"$ios"
echo "Public version notes: exact task IDs, curated text, platform scope, deduplication and no private subjects passed"

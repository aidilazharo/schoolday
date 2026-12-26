#!/usr/bin/env bash
# Android-independent routing checks for the debug-only World asset host.
set -euo pipefail
root="$(cd -- "$(dirname -- "$0")/.." && pwd)"
output="$(mktemp -d)"
trap 'rm -rf -- "$output"' EXIT
"${JAVAC:-javac}" -d "$output" \
 "$root/apps/android/app/src/main/java/com/schoolday/app/OfflineWorldRoutes.java" \
 "$root/apps/android/app/src/debug/java/com/schoolday/app/WorldLabRoutes.java" \
 "$root/scripts/fixtures/WorldLabRoutesCheck.java"
java -cp "$output" com.schoolday.app.WorldLabRoutesCheck

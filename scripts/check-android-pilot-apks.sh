#!/usr/bin/env bash
# Validate the merged manifests from CI's local debug or unsigned release APKs.
set -euo pipefail
variant="${1:-}"
case "$variant" in
  debug|release) ;;
  *) printf 'Expected Android variant debug or release.\n' >&2; exit 2 ;;
esac
root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
shopt -s nullglob
apks=("$root/apps/android/app/build/outputs/apk/$variant/"*.apk)
if (( ${#apks[@]} == 0 )); then
  printf 'No Android %s APK found.\n' "$variant" >&2
  exit 1
fi
manifest="$(mktemp)"
trap 'rm -f "$manifest"' EXIT
for apk in "${apks[@]}"; do
  "${ANDROID_HOME:?Android SDK required}/cmdline-tools/latest/bin/apkanalyzer" manifest print "$apk" > "$manifest"
  python3 "$root/scripts/test-native-pilot-scope.py" --android-manifest "$manifest" --android-variant "$variant" --android-world-cutover "${SCHOOLDAY_WORLD_CUTOVER:-false}"
done

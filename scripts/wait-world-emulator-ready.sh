#!/usr/bin/env bash
# Only the disposable hosted Android World test emulator. Never operate on a phone.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${ANDROID_SERIAL:-}" =~ ^emulator-555[46]$ ]]
[[ $# == 1 && "$1" =~ ^[0-9]+$ ]]
pid=$1
# Bounded command calls and readiness deadline. A booted emulator may still be
# displaying lock screen or processing package and WebView initialization.
for cmd in 'input keyevent KEYCODE_WAKEUP' 'wm dismiss-keyguard' 'svc power stayon true' \
  'settings put global window_animation_scale 0' \
  'settings put global transition_animation_scale 0' \
  'settings put global animator_duration_scale 0'; do
  # The words are from the fixed literal allowlist above, never user input.
  timeout 10 adb shell $cmd
done
deadline=$((SECONDS + 90))
while kill -0 "$pid" 2>/dev/null && (( SECONDS < deadline )); do
  home=$(timeout 10 adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.HOME 2>/dev/null | tr -d '\r' | tail -1 || true)
  if [[ "$home" =~ ^[A-Za-z0-9_.]+/[A-Za-z0-9_.$]+$ ]]; then
    # A successful synchronous launcher start is not sufficient if a system
    # dialog holds focus. Require the resolved launcher actually to be focused.
    if timeout 15 adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.HOME > /dev/null 2>&1; then
      focus=$(timeout 10 adb shell dumpsys window 2>/dev/null | grep -E 'mCurrentFocus=' || true)
      provider=$(timeout 10 adb shell dumpsys webviewupdate 2>/dev/null | tr -d '\r' | grep -F 'Current WebView package (name, version):' || true)
      provider=${provider#*Current WebView package (name, version): }
      if [[ "$focus" == *"${home%/*}/"* && "$provider" =~ ^\([A-Za-z0-9_.]+, ]]; then
        echo "Disposable Android launcher and WebView ready"
        exit 0
      fi
    fi
  fi
  sleep 3
done
echo 'Android emulator launcher/WebView readiness failed; checkpoint test not run' >&2
timeout 10 adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp|mScreenOn' || true
timeout 10 adb shell dumpsys webviewupdate || true
exit 1

#!/usr/bin/env bash
# Disposable CI emulator only. Never install or clear data on a connected device.
set -euo pipefail
: "${RUNNER_TEMP:?}" "${ANDROID_HOME:?}" "${SCHOOLDAY_INTERNAL_WORLD_STAGE:?}"
[[ "${GITHUB_ACTIONS:-}" == true ]]
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
image='system-images;android-34;google_apis;x86_64'
sdkmanager "$image" emulator
export ANDROID_USER_HOME="$RUNNER_TEMP/world-android"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
avdmanager create avd --device pixel_5 --name world-ci --package "$image" <<<no
test -s "$ANDROID_AVD_HOME/world-ci.ini"
"$ANDROID_HOME/emulator/emulator" -list-avds | grep -Fx world-ci
export ANDROID_SERIAL=emulator-5554
adb start-server
"$ANDROID_HOME/emulator/emulator" -accel-check
"$ANDROID_HOME/emulator/emulator" -avd world-ci -cores 2 -memory 2048 -partition-size 2048 -port 5554 -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader >"$RUNNER_TEMP/world-emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
deadline=$((SECONDS + 300))
until [[ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; do
  if ! kill -0 "$pid" 2>/dev/null || (( SECONDS >= deadline )); then
    tail -60 "$RUNNER_TEMP/world-emulator.log"
    echo "Android emulator exited or timed out before boot completed" >&2
    exit 1
  fi
  sleep 3
done
adb shell input keyevent 82
adb install apps/android/app/build/outputs/apk/debug/app-debug.apk
adb install apps/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w com.schoolday.aidilazhar.test/com.schoolday.app.WorldLabInstrumentation | tee "$RUNNER_TEMP/world-result.log"
grep -Fq 'World checkpoint reopened' "$RUNNER_TEMP/world-result.log"

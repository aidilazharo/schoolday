#!/usr/bin/env bash
# Disposable CI emulator only. Never install or clear data on a connected device.
set -euo pipefail
: "${RUNNER_TEMP:?}" "${ANDROID_HOME:?}" "${SCHOOLDAY_INTERNAL_WORLD_STAGE:?}"
[[ "${GITHUB_ACTIONS:-}" == true ]]
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
image='system-images;android-34;google_apis;x86_64'
sdkmanager "$image" emulator
avdmanager create avd --name world-ci --package "$image" <<<no
export ANDROID_SERIAL=emulator-5554
emulator -avd world-ci -port 5554 -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader_indirect >"$RUNNER_TEMP/world-emulator.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
timeout 240 bash -c 'until [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d "\r")" == 1 ]]; do sleep 3; done'
adb shell input keyevent 82
adb install apps/android/app/build/outputs/apk/debug/app-debug.apk
adb install apps/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
adb shell am instrument -w com.schoolday.aidilazhar.test/com.schoolday.app.WorldLabInstrumentation | tee "$RUNNER_TEMP/world-result.log"
grep -Fq 'World checkpoint reopened' "$RUNNER_TEMP/world-result.log"

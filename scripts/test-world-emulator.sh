#!/usr/bin/env bash
# Disposable CI emulator only. Never install or clear data on a connected device.
set -euo pipefail
: "${RUNNER_TEMP:?}" "${ANDROID_HOME:?}" "${SCHOOLDAY_INTERNAL_WORLD_STAGE:?}"
[[ "${GITHUB_ACTIONS:-}" == true ]]
export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
image='system-images;android-34;default;x86_64'
sdkmanager "$image" emulator
suffix=""; port=5554
if [[ "${SCHOOLDAY_WORLD_CUTOVER:-false}" == true ]]; then suffix="-cutover"; port=5556; fi
export ANDROID_USER_HOME="$RUNNER_TEMP/world-android$suffix"
export ANDROID_AVD_HOME="$ANDROID_USER_HOME/avd"
mkdir -p "$ANDROID_AVD_HOME"
avdmanager create avd --device pixel_5 --name world-ci --package "$image" <<<no
test -s "$ANDROID_AVD_HOME/world-ci.ini"
"$ANDROID_HOME/emulator/emulator" -list-avds | grep -Fx world-ci
export ANDROID_SERIAL="emulator-$port"
adb start-server
# SDK/emulator setup and a previous emulator shutdown can reset the KVM ACL.
# Restore access only on a GitHub-hosted disposable runner, for its user only.
if [[ ! -r /dev/kvm || ! -w /dev/kvm ]]; then
  [[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && -c /dev/kvm ]]
  sudo setfacl -m "u:$(id -un):rw" /dev/kvm
fi
"$ANDROID_HOME/emulator/emulator" -accel-check
"$ANDROID_HOME/emulator/emulator" -avd world-ci -cores 2 -memory 2048 -partition-size 2048 -port "$port" -no-window -no-snapshot -no-audio -no-boot-anim -gpu swiftshader >"$RUNNER_TEMP/world-emulator.log" 2>&1 &
pid=$!
# Reap only this invocation's disposable emulator before the next variant.
# A second emulator must not inherit the previous process or stale ADB state.
cleanup_emulator() {
  timeout 10 adb emu kill >/dev/null 2>&1 || true
  kill "$pid" 2>/dev/null || true
  for ((i=0;i<20;i++)); do
    kill -0 "$pid" 2>/dev/null || break
    sleep 0.25
  done
  kill -KILL "$pid" 2>/dev/null || true
  wait "$pid" 2>/dev/null || true
}
trap cleanup_emulator EXIT
deadline=$((SECONDS + 300))
until [[ "$(timeout 10 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; do
  if ! kill -0 "$pid" 2>/dev/null || (( SECONDS >= deadline )); then
    tail -60 "$RUNNER_TEMP/world-emulator.log"
    echo "Android emulator exited or timed out before boot completed" >&2
    exit 1
  fi
  sleep 3
done
# Boot completion alone is not evidence of a usable, unlocked display.
bash scripts/wait-world-emulator-ready.sh "$pid"
adb install apps/android/app/build/outputs/apk/debug/app-debug.apk
adb install apps/android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
if ! timeout 360 adb shell am instrument -w com.schoolday.aidilazhar.test/com.schoolday.app.WorldLabInstrumentation | tee "$RUNNER_TEMP/world-result.log" ||
   ! grep -Fq 'World checkpoint reopened' "$RUNNER_TEMP/world-result.log"; then
  # Only the disposable fictional fixture, not a connected user device.
  timeout 10 adb shell dumpsys window | grep -E 'mCurrentFocus|mFocusedApp|mScreenOn' || true
  timeout 10 adb logcat -d -t 100 -s AndroidRuntime:E ActivityTaskManager:W || true
  exit 1
fi

# Validate the real minified release on the same disposable emulator after
# the existing debug regression. Cutover release packaging is checked separately.
if [[ "${SCHOOLDAY_WORLD_CUTOVER:-false}" != true ]]; then
  bash scripts/test-android-optimized-release.sh
fi

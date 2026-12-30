#!/usr/bin/env bash
# Disposable hosted CI emulator, using a newly generated fixture signing key.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${ANDROID_SERIAL:-}" == emulator-5554 ]]
: "${RUNNER_TEMP:?}" "${ANDROID_HOME:?}"
[[ "${SCHOOLDAY_WORLD_CUTOVER:-false}" != true ]]
[[ -z "${ANDROID_KEYSTORE_PATH:-}${ANDROID_KEYSTORE_PASSWORD:-}${ANDROID_KEY_ALIAS:-}${ANDROID_KEY_PASSWORD:-}" ]]
work="$(mktemp -d "$RUNNER_TEMP/schoolday-optimized-XXXXXX")"
trap 'rm -rf "$work"' EXIT

# A release-mode build of the actual application, with no configured API or
# Firebase account. Never contact the production service during this test.
env -u SCHOOLDAY_FIREBASE_APP_ID -u SCHOOLDAY_FIREBASE_API_KEY \
    -u SCHOOLDAY_FIREBASE_SENDER_ID -u SCHOOLDAY_FIREBASE_PROJECT_ID \
    SCHOOLDAY_API_URL="" gradle -p apps/android :app:assembleRelease :app:bundleRelease
python3 scripts/test-android-release-metadata.py
python3 scripts/check-android-release-metadata.py \
  apps/android/app/build/outputs/bundle/release/app-release.aab \
  apps/android/app/build/outputs/mapping/release/mapping.txt
apk=apps/android/app/build/outputs/apk/release/app-release-unsigned.apk
test -s "$apk"
test -s apps/android/app/build/outputs/mapping/release/mapping.txt
mapfile -t signers < <(find "$ANDROID_HOME/build-tools" -type f -name apksigner | sort -V)
(( ${#signers[@]} > 0 ))
signer="${signers[-1]}"
tools="$(dirname "$signer")"
keytool -genkeypair -keystore "$work/fixture.p12" -storetype PKCS12 \
  -storepass fixture-only -keypass fixture-only -alias fixture -keyalg RSA \
  -keysize 2048 -validity 2 -dname 'CN=Schoolday Disposable CI Fixture' >/dev/null 2>&1
"$tools/zipalign" -f 4 "$apk" "$work/aligned.apk"
"$signer" sign --ks "$work/fixture.p12" --ks-key-alias fixture \
  --ks-pass pass:fixture-only --key-pass pass:fixture-only \
  --out "$work/release.apk" "$work/aligned.apk"
"$signer" verify "$work/release.apk"

# The debug instrumentation suite has completed; this is its disposable
# emulator only, not a real device or a production account.
adb uninstall com.schoolday.aidilazhar.test >/dev/null
adb uninstall com.schoolday.aidilazhar >/dev/null
adb install "$work/release.apk" >/dev/null
adb shell svc wifi disable
adb shell svc data disable
adb shell am start -W -n com.schoolday.aidilazhar/com.schoolday.app.MainActivity | tee "$work/start.txt"
grep -Fq 'Status: ok' "$work/start.txt"

# Read only the UI hierarchy of the newly installed fictional release.
# Require the real quiz dismissal and visible sign-in screen, not just a PID.
dump() {
  timeout 15 adb shell uiautomator dump /sdcard/schoolday-release-fixture.xml >/dev/null 2>&1 &&
    timeout 10 adb exec-out cat /sdcard/schoolday-release-fixture.xml > "$work/ui.xml"
}
find_control() {
  python3 - "$work/ui.xml" "$1" "${2:-}" "${3:-}" <<'PY'
import re,sys,xml.etree.ElementTree as ET
try:
    root=ET.parse(sys.argv[1]).getroot()
    label,tag,kind=sys.argv[2:5]
    package='com.schoolday.aidilazhar'
    def labelled(n):
        return n.get('package')==package and any(label in (n.get(a) or '').splitlines()
                                                for a in ('text','content-desc'))
    def visible(n):
        return n.get('package')==package and n.get('enabled')=='true'
    if tag:
        matches=[n for n in root.iter('node') if visible(n) and n.get('resource-id')==tag
                 and any(labelled(child) for child in n.iter('node'))
                 and (kind!='field' or n.get('class')=='android.widget.EditText')
                 and (kind!='button' or n.get('clickable')=='true')]
    else:
        matches=[n for n in root.iter('node') if visible(n) and
                 (n.get('text')==label or n.get('content-desc')==label)]
    if len(matches)!=1:
        raise ValueError()
    m=re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",matches[0].get('bounds',''))
    if not m: raise ValueError()
    x1,y1,x2,y2=map(int,m.groups())
    if x2<=x1 or y2<=y1: raise ValueError()
    print((x1+x2)//2,(y1+y2)//2)
except (OSError,ET.ParseError,ValueError):
    sys.exit(1)
PY
}
auth_diagnostics() {
  python3 - "$work/ui.xml" <<'PYDIAG'
import sys,xml.etree.ElementTree as ET
try:
    nodes=[n for n in ET.parse(sys.argv[1]).getroot().iter('node')
           if n.get('package')=='com.schoolday.aidilazhar']
except (OSError,ET.ParseError):
    print('Optimized auth fixture: hierarchy unavailable')
    sys.exit(0)
for label,tag in [('Login','schoolday-auth-login'),('Register','schoolday-auth-register'),
                  ('Email','schoolday-auth-email'),('Full name','schoolday-auth-full-name')]:
    tagged=[n for n in nodes if n.get('resource-id')==tag]
    labelled=sum(label in (n.get('text') or '').splitlines() or
                 label in (n.get('content-desc') or '').splitlines() for n in nodes)
    print(f'Optimized auth fixture {tag}: tagged={len(tagged)} labelled={labelled} '
          f'enabled={sum(n.get("enabled")=="true" for n in tagged)} '
          f'clickable={sum(n.get("clickable")=="true" for n in tagged)} '
          f'editable={sum(n.get("class")=="android.widget.EditText" for n in tagged)}')
PYDIAG
}
verify_sign_in() {
local deadline=$((SECONDS+60))
local clicked=false pos x y
while (( SECONDS < deadline )); do
  if dump && pos=$(find_control "Skip"); then
    read -r x y <<< "$pos"
    adb shell input tap "$x" "$y"
    clicked=true
    break
  fi
  sleep 2
done
[[ "$clicked" == true ]] || { echo "Optimized release quiz dismissal not verified"; exit 1; }
deadline=$((SECONDS+60))
local ready=false
while (( SECONDS < deadline )); do
  # The registration reference uses a Login/Register segmented control.
  # Require both visible tabs and the real email input, not merely a title.
  if dump && find_control "Login" schoolday-auth-login >/dev/null &&
     find_control "Register" schoolday-auth-register button >/dev/null &&
     find_control "Email" schoolday-auth-email field >/dev/null; then
    ready=true
    break
  fi
  sleep 2
done
[[ "$ready" == true ]] || { echo "Optimized release login UI not verified"; auth_diagnostics; exit 1; }
}
verify_sign_in
# Exercise the actual registration route without a real account or network.
pos=$(find_control "Register" schoolday-auth-register button)
read -r x y <<< "$pos"
adb shell input tap "$x" "$y"
deadline=$((SECONDS+60))
registration_ready=false
while (( SECONDS < deadline )); do
  if dump && find_control "Full name" schoolday-auth-full-name field >/dev/null &&
     find_control "Email" schoolday-auth-email field >/dev/null; then
    registration_ready=true
    break
  fi
  sleep 2
done
[[ "$registration_ready" == true ]] || { echo "Optimized release registration UI not verified"; auth_diagnostics; exit 1; }
# Reopen, verify persisted private storage startup does not crash. No sign-in.
adb shell am force-stop com.schoolday.aidilazhar
adb shell am start -W -n com.schoolday.aidilazhar/com.schoolday.app.MainActivity > "$work/reopen.txt"
grep -Fq 'Status: ok' "$work/reopen.txt"
verify_sign_in
echo "Optimized release installed, launched, and sign-in rendered on disposable emulator"

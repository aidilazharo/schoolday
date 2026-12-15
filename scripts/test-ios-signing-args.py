#!/usr/bin/env python3
"""Exercise the real archive command without certificates or Xcode."""
import os
import subprocess
from pathlib import Path

source = Path(__file__).with_name("build-ios-signed.sh").read_text()
start = source.index("push_args=(archive)")
end = source.index('\napp="$work/Schoolday.xcarchive', start)
block = source[start:end]
subprocess.run(["bash", "-n", str(Path(__file__).with_name("build-ios-signed.sh"))], check=True)
for flag in (None, "", "false", "true"):
    env = dict(os.environ)
    env.pop("SCHOOLDAY_IOS_PUSH_ENABLED", None)
    if flag is not None:
        env["SCHOOLDAY_IOS_PUSH_ENABLED"] = flag
    shell = '''set -euo pipefail
work="/tmp/schoolday signing"
APPLE_TEAM_ID=TESTTEAM
name="Test distribution profile"
SCHOOLDAY_VERSION=0.0.1
SCHOOLDAY_BUILD_NUMBER=1
SCHOOLDAY_API_URL=https://api.schoolday.my
xcodebuild() { printf '%s\\n' "$@"; }
''' + block
    args = subprocess.check_output(["bash", "-c", shell], env=env, text=True).splitlines()
    assert args.count("archive") == 1 and args[-1] == "archive", args
    assert ("CODE_SIGN_ENTITLEMENTS=Schoolday-Push.entitlements" in args) == (flag == "true"), args
    assert "PROVISIONING_PROFILE_SPECIFIER=Test distribution profile" in args, args
    assert "/tmp/schoolday signing/Schoolday.xcarchive" in args, args
    assert "CODE_SIGN_STYLE=Manual" in args, args
    print(f"PASS: push flag {flag!r}")

# Guard the device-specific orientation settings alongside release signing checks.
import plistlib
import xml.etree.ElementTree as ET
root = Path(__file__).resolve().parents[1]
with (root / "apps/ios/Schoolday-Info.plist").open("rb") as f:
    plist = plistlib.load(f)
phone = {"UIInterfaceOrientationPortrait"}
tablet = {"UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"}
assert set(plist["UISupportedInterfaceOrientations"]) == phone
assert set(plist["UISupportedInterfaceOrientations~iphone"]) == phone
assert set(plist["UISupportedInterfaceOrientations~ipad"]) == tablet
assert plist["UIRequiresFullScreen"] is True
android = root / "apps/android/app/src/main"
for directory, expected in (("values", "1"), ("values-sw600dp", "6")):
    value = ET.parse(android / "res" / directory / "screen_orientation.xml").find("./integer[@name='schoolday_screen_orientation']")
    assert value is not None and value.text == expected
manifest = ET.parse(android / "AndroidManifest.xml")
ns = "{http://schemas.android.com/apk/res/android}"
activity = manifest.find(".//activity")
assert activity is not None and ns + "screenOrientation" not in activity.attrib
main_activity = (android / "java/com/schoolday/app/MainActivity.kt").read_text()
assert "resources.getInteger(R.integer.schoolday_screen_orientation)" in main_activity
assert "requestedOrientation=orientation" in main_activity
assert any(p.attrib.get(ns + "name") == "android.window.PROPERTY_COMPAT_ALLOW_RESTRICTED_RESIZABILITY" and p.attrib.get(ns + "value") == "true" for p in activity.findall("property"))
print("PASS: phone portrait / tablet landscape source configuration")
with (root / "apps/ios/SchooldayNotificationService-Info.plist").open("rb") as f:
    extension = plistlib.load(f)
assert extension["CFBundleVersion"] == "$(CURRENT_PROJECT_VERSION)"
assert extension["CFBundleShortVersionString"] == "$(MARKETING_VERSION)"
print("PASS: notification extension version metadata")

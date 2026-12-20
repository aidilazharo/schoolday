#!/usr/bin/env python3
"""Exercise the real archive command without certificates or Xcode."""
import datetime
import itertools
import os
import plistlib
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path

source = Path(__file__).with_name("build-ios-signed.sh").read_text()
start = source.index("push_args=(archive)")
end = source.index('\napp="$work/Schoolday.xcarchive', start)
block = source[start:end]
subprocess.run(["bash", "-n", str(Path(__file__).with_name("build-ios-signed.sh"))], check=True)
push_key = "SCHOOLDAY_IOS_PUSH_ENABLED"
communication_key = "SCHOOLDAY_IOS_COMMUNICATION_NOTIFICATIONS"
live_key = "SCHOOLDAY_IOS_LIVE_ACTIVITIES"
shell = r'''set -euo pipefail
work="/tmp/schoolday signing"
APPLE_TEAM_ID=TESTTEAM
name="Fixture app distribution profile"
extension_name="Fixture notification distribution profile"
live_name="Fixture widget distribution profile"
SCHOOLDAY_VERSION=0.0.1
SCHOOLDAY_BUILD_NUMBER=1
SCHOOLDAY_API_URL=https://api.example.invalid
xcodebuild() { printf '%s\n' "$@"; }
''' + block
for push, communication, live in itertools.product((None, "", "false", "true"), (False, True), (False, True)):
    env = dict(os.environ)
    for key in (push_key, communication_key, live_key):
        env.pop(key, None)
    if push is not None:
        env[push_key] = push
    env[communication_key] = str(communication).lower()
    env[live_key] = str(live).lower()
    args = subprocess.check_output(["bash", "-c", shell], env=env, text=True).splitlines()
    signing = [arg for arg in args if arg.startswith((
        "CODE_SIGN_ENTITLEMENTS=", "PROVISIONING_PROFILE_SPECIFIER=",
        "SCHOOLDAY_APP_PROFILE=", "SCHOOLDAY_EXTENSION_PROFILE=",
        "SCHOOLDAY_LIVE_ACTIVITY_PROFILE=", "SCHOOLDAY_LIVE_APP_ENTITLEMENTS=",
    ))]
    if live or communication:
        expected = ["SCHOOLDAY_APP_PROFILE=Fixture app distribution profile"]
    else:
        expected = ["PROVISIONING_PROFILE_SPECIFIER=Fixture app distribution profile"]
    if live:
        expected.append("SCHOOLDAY_LIVE_ACTIVITY_PROFILE=Fixture widget distribution profile")
    if communication:
        expected.append("SCHOOLDAY_EXTENSION_PROFILE=Fixture notification distribution profile")
    elif live:
        expected.append("SCHOOLDAY_LIVE_APP_ENTITLEMENTS=" + ("Schoolday-Push.entitlements" if push == "true" else ""))
    elif push == "true":
        expected.append("CODE_SIGN_ENTITLEMENTS=Schoolday-Push.entitlements")
    # The notification-only path repeats its identical app profile argument.
    # Compare unique values so a conflicting duplicate still fails.
    assert list(dict.fromkeys(signing)) == expected, (push, communication, live, signing)
    assert args.count("archive") == 1 and args[-1] == "archive", args
    assert "/tmp/schoolday signing/Schoolday.xcarchive" in args, args
    assert "CODE_SIGN_STYLE=Manual" in args, args
print("PASS: 16 push, notification extension and Live Activity archive argument combinations")

# Run only the isolated parser from the build script against fictional plist
# dictionaries. Do not invoke security, xcodebuild or read certificates.
validation_start = source.index('python3 - "$work/live.plist"')
validation = source[source.index("\n", validation_start) + 1:].split("\nPY\n", 1)[0]
bundle = "com.schoolday.aidilazhar.LiveActivityWidget"
team = "TESTTEAM"
profile_name = "Fixture widget distribution profile"
now = datetime.datetime.now(datetime.timezone.utc).replace(tzinfo=None)
expiration = now + datetime.timedelta(days=90)
profile = {"TeamIdentifier": [team], "ExpirationDate": expiration,
           "Entitlements": {"application-identifier": f"{team}.{bundle}"}}
other_profiles = {"com.schoolday.aidilazhar": "Fixture app distribution profile",
                  "com.schoolday.aidilazhar.NotificationService": "Fixture notification profile"}
with tempfile.TemporaryDirectory() as directory:
    profile_path = Path(directory) / "widget.plist"
    export_path = Path(directory) / "export.plist"
    original = plistlib.dumps({"provisioningProfiles": other_profiles, "method": "app-store"})
    def run_profile(candidate):
        profile_path.write_bytes(plistlib.dumps(candidate))
        export_path.write_bytes(original)
        return subprocess.run(
            [sys.executable, "-c", validation, str(profile_path), str(export_path), team, bundle, profile_name],
            text=True, capture_output=True, check=False,
        )
    for changed, message in (
        ({"TeamIdentifier": ["OTHERTEAM"]}, "team/bundle mismatch"),
        ({"Entitlements": {"application-identifier": f"{team}.com.schoolday.aidilazhar"}}, "team/bundle mismatch"),
        ({"Entitlements": {**profile["Entitlements"], "get-task-allow": True}}, "App Store distribution"),
        ({"ProvisionedDevices": ["fictional-device"]}, "App Store distribution"),
        ({"ProvisionsAllDevices": True}, "App Store distribution"),
        ({"ExpirationDate": now - datetime.timedelta(days=1)}, "profile expired"),
    ):
        result = run_profile({**profile, **changed})
        assert result.returncode != 0 and message in result.stderr, result
        assert export_path.read_bytes() == original, "Rejected widget profile changed export options"
    result = run_profile(profile)
    assert result.returncode == 0, result
    exported = plistlib.loads(export_path.read_bytes())
    assert exported == {"provisioningProfiles": {**other_profiles, bundle: profile_name}, "method": "app-store"}
print("PASS: fictional Live Activity provisioning profiles accepted or rejected without altering other mappings")

# Guard the device-specific orientation settings alongside release signing checks.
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
with (root / "apps/ios/SchooldayLiveActivityWidget-Info.plist").open("rb") as f:
    widget = plistlib.load(f)
assert plist["NSSupportsLiveActivities"] is True
assert widget["NSExtension"]["NSExtensionPointIdentifier"] == "com.apple.widgetkit-extension"
assert widget["CFBundleVersion"] == "$(CURRENT_PROJECT_VERSION)"
assert widget["CFBundleShortVersionString"] == "$(MARKETING_VERSION)"
print("PASS: host and widget Live Activity metadata")

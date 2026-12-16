#!/usr/bin/env bash
# Run only on an isolated macOS CI runner. Never commit signing material.
set -euo pipefail
: "${APPLE_CERTIFICATE_BASE64:?Missing distribution certificate}" "${APPLE_CERTIFICATE_PASSWORD:?Missing certificate password}" "${APPLE_PROVISIONING_PROFILE_BASE64:?Missing provisioning profile}" "${APPLE_TEAM_ID:?Missing team ID}" "${SCHOOLDAY_VERSION:?Missing version}" "${SCHOOLDAY_BUILD_NUMBER:?Missing build number}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUNDLE_ID=com.schoolday.aidilazhar
python3 "$ROOT/scripts/ios-sdk.py" check
umask 077
work=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/schoolday-sign.XXXXXXXX")
keychain="$work/signing.keychain-db"
profile_path=''
extension_profile_path=''
live_profile_path=''
cleanup() {
  if [[ -n "$profile_path" ]]; then rm -f "$profile_path"; fi
  if [[ -n "$extension_profile_path" ]]; then rm -f "$extension_profile_path"; fi
  if [[ -n "$live_profile_path" ]]; then rm -f "$live_profile_path"; fi
  security delete-keychain "$keychain" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
printf '%s' "$APPLE_CERTIFICATE_BASE64" | base64 -D > "$work/certificate.p12"
printf '%s' "$APPLE_PROVISIONING_PROFILE_BASE64" | base64 -D > "$work/profile.mobileprovision"
unset APPLE_CERTIFICATE_BASE64 APPLE_PROVISIONING_PROFILE_BASE64
security cms -D -i "$work/profile.mobileprovision" > "$work/profile.plist"
uuid=$(/usr/libexec/PlistBuddy -c 'Print UUID' "$work/profile.plist")
name=$(/usr/libexec/PlistBuddy -c 'Print Name' "$work/profile.plist")
python3 - "$work/profile.plist" "$APPLE_TEAM_ID" "$BUNDLE_ID" <<'PY'
import datetime, plistlib, sys
with open(sys.argv[1], "rb") as f:
    p = plistlib.load(f)
team, bundle = sys.argv[2:]
import os
if team not in p.get("TeamIdentifier", []):
    raise SystemExit("Provisioning profile team mismatch")
entitlements = p["Entitlements"]
if os.environ.get("SCHOOLDAY_IOS_PUSH_ENABLED") == "true" and entitlements.get("aps-environment") != "production":
    raise SystemExit("Push-enabled iOS builds require a refreshed production APNs provisioning profile")
if entitlements.get("application-identifier") != f"{team}.{bundle}":
    raise SystemExit("Provisioning profile bundle ID mismatch")
if p.get("ProvisionedDevices") or p.get("ProvisionsAllDevices") or entitlements.get("get-task-allow"):
    raise SystemExit("App Store Connect distribution profile required")
expiry = p["ExpirationDate"]
if expiry.replace(tzinfo=datetime.timezone.utc) <= datetime.datetime.now(datetime.timezone.utc):
    raise SystemExit("Provisioning profile expired")
PY
password=$(openssl rand -hex 32)
security create-keychain -p "$password" "$keychain"
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$password" "$keychain"
security import "$work/certificate.p12" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign -T /usr/bin/security
unset APPLE_CERTIFICATE_PASSWORD
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$password" "$keychain" >/dev/null
security list-keychains -d user -s "$keychain"
security find-identity -v -p codesigning "$keychain" | grep 'Apple Distribution'
mkdir -p "$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles"
profile_path="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/$uuid.mobileprovision"
cp "$work/profile.mobileprovision" "$profile_path"
python3 - "$work/export.plist" "$APPLE_TEAM_ID" "$BUNDLE_ID" "$name" <<'PY'
import plistlib, sys
with open(sys.argv[1], "wb") as f:
    plistlib.dump({
        "method": "app-store-connect", "destination": "export",
        "signingStyle": "manual", "teamID": sys.argv[2],
        "signingCertificate": "Apple Distribution",
        "provisioningProfiles": {sys.argv[3]: sys.argv[4]},
        "manageAppVersionAndBuildNumber": False,
    }, f)
PY
cd "$ROOT/apps/ios"
# Rich notifications use separate profiles for the containing app and extension.
# Keep the existing signed build available until the Apple capability is provisioned.
if [[ "${SCHOOLDAY_IOS_COMMUNICATION_NOTIFICATIONS:-false}" == true ]]; then
  [[ "${SCHOOLDAY_IOS_PUSH_ENABLED:-false}" == true ]] || { echo 'Communication notifications require iOS push enabled'; exit 1; }
  : "${APPLE_NOTIFICATION_PROFILE_BASE64:?Missing notification service extension provisioning profile}"
  printf '%s' "$APPLE_NOTIFICATION_PROFILE_BASE64" | base64 -D > "$work/notification.mobileprovision"
  unset APPLE_NOTIFICATION_PROFILE_BASE64
  security cms -D -i "$work/notification.mobileprovision" > "$work/notification.plist"
  extension_bundle="$BUNDLE_ID.NotificationService"
  extension_uuid=$(/usr/libexec/PlistBuddy -c 'Print UUID' "$work/notification.plist")
  extension_name=$(/usr/libexec/PlistBuddy -c 'Print Name' "$work/notification.plist")
  python3 - "$work/profile.plist" "$work/notification.plist" "$work/export.plist" "$APPLE_TEAM_ID" "$extension_bundle" "$extension_name" <<'PY'
import datetime, plistlib, sys
parent, extension, export, team, bundle, name = sys.argv[1:]
with open(parent, "rb") as f: app = plistlib.load(f)
if app["Entitlements"].get("com.apple.developer.usernotifications.communication") is not True:
    raise SystemExit("Refresh main App Store profile with Communication Notifications capability")
with open(extension, "rb") as f: p = plistlib.load(f)
e = p["Entitlements"]
if team not in p.get("TeamIdentifier", []) or e.get("application-identifier") != f"{team}.{bundle}":
    raise SystemExit("Notification extension profile team/bundle mismatch")
if p.get("ProvisionedDevices") or p.get("ProvisionsAllDevices") or e.get("get-task-allow"):
    raise SystemExit("Notification extension requires App Store distribution profile")
if p["ExpirationDate"].replace(tzinfo=datetime.timezone.utc) <= datetime.datetime.now(datetime.timezone.utc):
    raise SystemExit("Notification extension profile expired")
with open(export, "rb") as f: options = plistlib.load(f)
options["provisioningProfiles"][bundle] = name
with open(export, "wb") as f: plistlib.dump(options, f)
PY
  extension_profile_path="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/$extension_uuid.mobileprovision"
  cp "$work/notification.mobileprovision" "$extension_profile_path"
  xcodegen generate --spec project-communication.yml
else
  xcodegen generate --spec project.yml
fi
# Live Activities require a separate App Store widget profile. Opt in without breaking existing releases.
if [[ "${SCHOOLDAY_IOS_LIVE_ACTIVITIES:-false}" == true ]]; then
  : "${APPLE_LIVE_ACTIVITY_PROFILE_BASE64:?Missing Live Activity widget provisioning profile}"
  printf '%s' "$APPLE_LIVE_ACTIVITY_PROFILE_BASE64" | base64 -D > "$work/live.mobileprovision"
  unset APPLE_LIVE_ACTIVITY_PROFILE_BASE64
  security cms -D -i "$work/live.mobileprovision" > "$work/live.plist"
  live_bundle="$BUNDLE_ID.LiveActivityWidget"
  live_uuid=$(/usr/libexec/PlistBuddy -c 'Print UUID' "$work/live.plist")
  live_name=$(/usr/libexec/PlistBuddy -c 'Print Name' "$work/live.plist")
  python3 - "$work/live.plist" "$work/export.plist" "$APPLE_TEAM_ID" "$live_bundle" "$live_name" <<'PY'
import datetime, plistlib, sys
profile, export, team, bundle, name = sys.argv[1:]
with open(profile, "rb") as handle: p = plistlib.load(handle)
e = p["Entitlements"]
if team not in p.get("TeamIdentifier", []) or e.get("application-identifier") != f"{team}.{bundle}":
    raise SystemExit("Live Activity profile team/bundle mismatch")
if p.get("ProvisionedDevices") or p.get("ProvisionsAllDevices") or e.get("get-task-allow"):
    raise SystemExit("Live Activity requires App Store distribution profile")
if p["ExpirationDate"].replace(tzinfo=datetime.timezone.utc) <= datetime.datetime.now(datetime.timezone.utc):
    raise SystemExit("Live Activity profile expired")
with open(export, "rb") as handle: options = plistlib.load(handle)
options["provisioningProfiles"][bundle] = name
with open(export, "wb") as handle: plistlib.dump(options, handle)
PY
  live_profile_path="$HOME/Library/Developer/Xcode/UserData/Provisioning Profiles/$live_uuid.mobileprovision"
  cp "$work/live.mobileprovision" "$live_profile_path"
  if [[ "${SCHOOLDAY_IOS_COMMUNICATION_NOTIFICATIONS:-false}" == true ]]; then
    xcodegen generate --spec project-communication-live-activities.yml
  else
    xcodegen generate --spec project-live-activities.yml
  fi
fi
# Signing runs in an isolated checkout. Normalize opaque grayscale/palette assets
# to RGB without changing appearance or rewriting the managed server checkout.
python3 - <<'PY'
from pathlib import Path
from PIL import Image
p=Path("Schoolday/Assets.xcassets/AppIcon.appiconset/AppIcon.png")
with Image.open(p) as im:
    if im.size != (1024,1024) or im.convert("RGBA").getchannel("A").getextrema() != (255,255):
        raise SystemExit("Invalid iOS app icon")
    if im.mode != "RGB":
        rgb=im.convert("RGB")
        rgb.save(p,format="PNG",optimize=True)
PY
# Keep the array nonempty under set -u, including macOS Bash 3.2.
push_args=(archive)
if [[ "${SCHOOLDAY_IOS_PUSH_ENABLED:-false}" == true ]]; then push_args=(CODE_SIGN_ENTITLEMENTS=Schoolday-Push.entitlements archive); fi
if [[ "${SCHOOLDAY_IOS_COMMUNICATION_NOTIFICATIONS:-false}" == true ]]; then
  push_args=(SCHOOLDAY_APP_PROFILE="$name" SCHOOLDAY_EXTENSION_PROFILE="$extension_name" archive)
  profile_args=(SCHOOLDAY_APP_PROFILE="$name")
else
  profile_args=(PROVISIONING_PROFILE_SPECIFIER="$name")
fi
if [[ "${SCHOOLDAY_IOS_LIVE_ACTIVITIES:-false}" == true ]]; then
  profile_args=(SCHOOLDAY_APP_PROFILE="$name" SCHOOLDAY_LIVE_ACTIVITY_PROFILE="$live_name")
  if [[ "${SCHOOLDAY_IOS_COMMUNICATION_NOTIFICATIONS:-false}" == true ]]; then
    push_args=(SCHOOLDAY_EXTENSION_PROFILE="$extension_name" archive)
  else
    live_entitlements=''
    if [[ "${SCHOOLDAY_IOS_PUSH_ENABLED:-false}" == true ]]; then live_entitlements=Schoolday-Push.entitlements; fi
    push_args=(SCHOOLDAY_LIVE_APP_ENTITLEMENTS="$live_entitlements" archive)
  fi
fi
xcodebuild -project Schoolday.xcodeproj -scheme Schoolday -configuration Release \
  -destination 'generic/platform=iOS' -archivePath "$work/Schoolday.xcarchive" \
  DEVELOPMENT_TEAM="$APPLE_TEAM_ID" CODE_SIGN_STYLE=Manual CODE_SIGN_IDENTITY="Apple Distribution" \
  "${profile_args[@]}" MARKETING_VERSION="$SCHOOLDAY_VERSION" \
  CURRENT_PROJECT_VERSION="$SCHOOLDAY_BUILD_NUMBER" SCHOOLDAY_API_URL="${SCHOOLDAY_API_URL:-}" "${push_args[@]}"
app="$work/Schoolday.xcarchive/Products/Applications/Schoolday.app"
codesign --verify --deep --strict "$app"
if [[ "${SCHOOLDAY_IOS_COMMUNICATION_NOTIFICATIONS:-false}" == true ]]; then
  test -d "$app/PlugIns/SchooldayNotificationService.appex"
fi
if [[ "${SCHOOLDAY_IOS_LIVE_ACTIVITIES:-false}" == true ]]; then
  test -d "$app/PlugIns/SchooldayLiveActivityWidget.appex"
fi
python3 "$ROOT/scripts/ios-sdk.py" validate "$app"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$app/Info.plist")" = "$BUNDLE_ID"
test "$(/usr/libexec/PlistBuddy -c 'Print CFBundleVersion' "$app/Info.plist")" = "$SCHOOLDAY_BUILD_NUMBER"
# Verify the intended full-screen device-specific orientation policy in the signed archive.
python3 - "$app/Info.plist" <<'PY'
import plistlib, sys
with open(sys.argv[1], "rb") as f:
    p = plistlib.load(f)
phone = {"UIInterfaceOrientationPortrait"}
tablet = {"UIInterfaceOrientationLandscapeLeft", "UIInterfaceOrientationLandscapeRight"}
for key, required in (("UISupportedInterfaceOrientations", phone), ("UISupportedInterfaceOrientations~iphone", phone), ("UISupportedInterfaceOrientations~ipad", tablet)):
    if set(p.get(key, [])) != required:
        raise SystemExit(f"Incorrect device orientation policy in archived Info.plist: {key}")
if p.get("UIRequiresFullScreen") is not True:
    raise SystemExit("Full-screen compatibility setting missing from archived Info.plist")
print("Archived Info.plist orientation validation passed.")
PY
xcodebuild -exportArchive -archivePath "$work/Schoolday.xcarchive" -exportPath "$work/export" -exportOptionsPlist "$work/export.plist"
ipa=$(find "$work/export" -maxdepth 1 -name '*.ipa' -type f -print -quit)
test -s "$ipa"
python3 "$ROOT/scripts/ios-sdk.py" validate "$ipa"
mkdir -p "$ROOT/release-assets"
cp "$ipa" "$ROOT/release-assets/schoolday-$SCHOOLDAY_VERSION.ipa"

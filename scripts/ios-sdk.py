#!/usr/bin/env python3
"""Select a stable Xcode and verify the actual SDK embedded in iOS artifacts."""
import argparse
import os
import plistlib
import re
import subprocess
import sys
import zipfile
from pathlib import Path

MIN_MAJOR = 27
BUNDLE = "com.schoolday.aidilazhar"

def numeric(value):
    if not isinstance(value, str) or not re.fullmatch(r"\d+(?:\.\d+){0,2}", value):
        raise ValueError("Invalid toolchain version")
    return tuple(map(int, value.split(".")))

def run(args, developer=None):
    env = dict(os.environ)
    if developer:
        env["DEVELOPER_DIR"] = str(developer)
    return subprocess.check_output(args, env=env, text=True, stderr=subprocess.DEVNULL, timeout=30).strip()

def toolchain(developer=None):
    xcode = run(["xcodebuild", "-version"], developer)
    match = re.fullmatch(r"Xcode (\d+(?:\.\d+){0,2})\nBuild version [A-Za-z0-9]+", xcode)
    if not match:
        raise ValueError("Unsupported Xcode version output")
    sdk = run(["xcrun", "--sdk", "iphoneos", "--show-sdk-version"], developer)
    xv, sv = numeric(match[1]), numeric(sdk)
    if xv[0] < MIN_MAJOR or sv[0] < MIN_MAJOR:
        raise ValueError("Xcode and iOS SDK 27 or later required (ITMS-90725)")
    return xv, sv

def select():
    candidates = {}
    for app in Path("/Applications").glob("Xcode*.app"):
        resolved = app.resolve()
        if re.search(r"beta|preview|(?:^|[._ -])rc(?:[._ -]|\d|$)", str(resolved), re.I):
            continue
        developer = resolved / "Contents/Developer"
        if not developer.is_dir() or developer in candidates:
            continue
        try:
            candidates[developer] = toolchain(developer)
        except (OSError, ValueError, subprocess.SubprocessError):
            continue
    if not candidates:
        raise ValueError("No eligible stable Xcode with iOS SDK 27+ installed; use xcode-27 runner")
    developer = max(candidates, key=lambda p: (candidates[p], str(p)))
    if os.environ.get("GITHUB_ENV"):
        with open(os.environ["GITHUB_ENV"], "a", encoding="utf-8") as env:
            env.write(f"DEVELOPER_DIR={developer}\n")
    print(f"Selected {developer}; Xcode {'.'.join(map(str,candidates[developer][0]))}; iOS SDK {'.'.join(map(str,candidates[developer][1]))}")
    return developer

def validate_plist(info):
    sdk = info.get("DTSDKName", "")
    match = re.fullmatch(r"iphoneos(\d+(?:\.\d+){0,2})", sdk) if isinstance(sdk, str) else None
    if not match or numeric(match[1])[0] < MIN_MAJOR:
        raise ValueError("ITMS-90725: artifact must use iOS device SDK 27 or later")
    if info.get("DTPlatformName") != "iphoneos":
        raise ValueError("Artifact is not an iOS device build")
    if info.get("CFBundleIdentifier") != BUNDLE:
        raise ValueError("Unexpected bundle identifier")
    expected = os.environ.get("SCHOOLDAY_VERSION")
    if expected and info.get("CFBundleShortVersionString") != expected:
        raise ValueError("Artifact release version mismatch")
    expected_build = os.environ.get("SCHOOLDAY_BUILD_NUMBER")
    if expected_build and info.get("CFBundleVersion") != expected_build:
        raise ValueError("Artifact build number mismatch")
    return sdk

def validate(path):
    path = Path(path)
    if path.is_dir():
        with (path / "Info.plist").open("rb") as f:
            info = plistlib.load(f)
    else:
        with zipfile.ZipFile(path) as z:
            names = [n for n in z.namelist() if re.fullmatch(r"Payload/[^/]+\.app/Info\.plist", n)]
            if len(names) != 1:
                raise ValueError("Expected one top-level application in IPA")
            info = plistlib.loads(z.read(names[0]))
    print("Verified artifact SDK: " + validate_plist(info))

def main():
    p = argparse.ArgumentParser()
    p.add_argument("action", choices=["select", "check", "validate"])
    p.add_argument("artifact", nargs="?")
    a = p.parse_args()
    try:
        if a.action == "select":
            select()
        elif a.action == "check":
            x, s = toolchain()
            print("Verified Xcode " + ".".join(map(str,x)) + "; iOS SDK " + ".".join(map(str,s)))
        else:
            if not a.artifact:
                p.error("validate requires an app directory or IPA")
            validate(a.artifact)
    except (OSError, ValueError, subprocess.SubprocessError, zipfile.BadZipFile, plistlib.InvalidFileException) as e:
        print("iOS SDK validation failed: " + str(e), file=sys.stderr)
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
